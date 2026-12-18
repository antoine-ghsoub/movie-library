import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AuditService } from '../common/audit/audit.service.js';
import type { AuthUser } from '../common/auth/auth-user.js';
import { PasswordService, ServerBusyException } from '../common/auth/password.service.js';
import { SessionService } from '../common/auth/session.service.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { AppTransaction } from '../db/connection.js';
import { DatabaseService } from '../db/database.service.js';
import {
  CRITIC_ACCOUNTS,
  DEMO_ADMIN_DISPLAY_NAME,
  DEMO_ADMIN_EMAIL,
  GENERATED_ADMIN_PASSWORD_LENGTH,
  PUBLIC_DEMO_ACCOUNTS,
} from './demo-accounts.js';
import {
  SEED_SNAPSHOT_LOADER,
  type SeedSnapshot,
  type SeedSnapshotLoader,
} from './seed-snapshot.js';
import {
  SeedRepository,
  type NewDemoAccount,
  type NewRating,
  type NewReview,
} from './seed.repository.js';
import { generateActivity } from './synthetic-activity.js';

/** What one seed run changed. */
export interface SeedSummary {
  snapshotVersion: string;
  /** False when this snapshot version had already been applied: the catalog was not touched. */
  catalogSeeded: boolean;
  moviesInserted: number;
  peopleInserted: number;
  ratingsInserted: number;
  reviewsInserted: number;
  accountsCreated: number;
  /** True when ADMIN_PASSWORD no longer matched the admin account (its sessions were ended). */
  adminPasswordChanged: boolean;
  durationMs: number;
}

/** Account changes, worked out and hashed before the (synchronous) transaction opens. */
interface AccountPlan {
  create: NewDemoAccount[];
  adminPasswordUpdate: { userId: number; passwordHash: string } | null;
  /** Set when the admin account is created with a generated password, so it is logged once. */
  generatedAdminPassword: string | null;
}

const ALL_DEMO_EMAILS = [
  ...PUBLIC_DEMO_ACCOUNTS.map((account) => account.email),
  DEMO_ADMIN_EMAIL,
  ...CRITIC_ACCOUNTS.map((critic) => critic.email),
];

/**
 * Loads the movie snapshot and the demo accounts into the database.
 *
 * Runs at every start (unless SEED_ON_START=false) and must be cheap when there is nothing to do.
 * Each run is one transaction, so a failed seed leaves the database as it was.
 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SEED_SNAPSHOT_LOADER) private readonly loadSnapshot: SeedSnapshotLoader,
    private readonly database: DatabaseService,
    private readonly repository: SeedRepository,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.seedOnStart) {
      await this.seed();
    }
  }

  /** True once a snapshot has been applied (the readiness probe reports it). */
  isSeeded(): boolean {
    return this.repository.readSeedVersion() !== null;
  }

  /**
   * Creates missing demo accounts, applies ADMIN_PASSWORD, and inserts the snapshot's movies with
   * their synthetic ratings and reviews when this snapshot version has not been applied yet.
   * Only movies missing by Wikidata id are inserted. Existing rows are never changed, so an
   * editor's edits and deletions survive a restart and a new snapshot.
   */
  async seed(now: Date = new Date()): Promise<SeedSummary> {
    const started = performance.now();
    const snapshot = this.loadSnapshot();
    const plan = await this.planAccounts(now);
    const result = this.database.transaction((tx) => this.apply(tx, snapshot, plan));
    return this.finish(result, plan, started);
  }

  /**
   * Deletes the catalog, all ratings, reviews and watchlists, every account that is not a demo
   * account or an admin (the caller's always survives) and every session but the caller's, then
   * seeds again. One audited transaction. Demo account passwords are left as they are.
   */
  async resetDemoData(
    actor: AuthUser,
    requestId: string | null = null,
    now: Date = new Date(),
  ): Promise<SeedSummary> {
    const started = performance.now();
    const snapshot = this.loadSnapshot();
    // Demo accounts are not deleted, so this plan, made before the deletion, stays valid.
    const plan = await this.planAccounts(now);
    const result = this.database.transaction((tx) => {
      this.repository.deleteDemoContent(tx, actor.id);
      const applied = this.apply(tx, snapshot, plan);
      this.audit.record(tx, {
        actor,
        action: 'demo.reset',
        entityType: 'demo',
        entityId: null,
        requestId,
      });
      return applied;
    });
    return this.finish(result, plan, started);
  }

  /**
   * Hashes one password at a time (each `await` finishes before the next starts), so the seeder
   * never has more than one hash waiting and cannot meet PasswordService's waiting-line limit.
   */
  private async planAccounts(now: Date): Promise<AccountPlan> {
    const existing = new Map(
      this.repository.findDemoAccounts(ALL_DEMO_EMAILS).map((row) => [row.email, row]),
    );
    const plan: AccountPlan = {
      create: [],
      adminPasswordUpdate: null,
      generatedAdminPassword: null,
    };

    // Created once; a later password change (if any) is kept, not reset on every start.
    for (const account of PUBLIC_DEMO_ACCOUNTS) {
      if (!existing.has(account.email)) {
        plan.create.push({
          email: account.email,
          displayName: account.displayName,
          role: account.role,
          passwordHash: await this.passwords.hash(account.password),
          disabledAt: null,
        });
      }
    }

    const admin = existing.get(DEMO_ADMIN_EMAIL);
    const configuredPassword = this.config.adminPassword;
    if (!admin) {
      const password = configuredPassword ?? generatePassword();
      plan.generatedAdminPassword = configuredPassword ? null : password;
      plan.create.push({
        email: DEMO_ADMIN_EMAIL,
        displayName: DEMO_ADMIN_DISPLAY_NAME,
        role: 'admin',
        passwordHash: await this.passwords.hash(password),
        disabledAt: null,
      });
    } else if (
      configuredPassword &&
      !(await this.matches(admin.passwordHash, configuredPassword))
    ) {
      // ADMIN_PASSWORD was rotated: the restart applies it.
      plan.adminPasswordUpdate = {
        userId: admin.id,
        passwordHash: await this.passwords.hash(configuredPassword),
      };
    }

    const missingCritics = CRITIC_ACCOUNTS.filter((critic) => !existing.has(critic.email));
    if (missingCritics.length > 0) {
      // The hash of a random secret that is thrown away: no password will ever match it.
      const unusableHash = await this.passwords.hash(randomBytes(32).toString('base64url'));
      for (const critic of missingCritics) {
        plan.create.push({
          ...critic,
          role: 'member',
          passwordHash: unusableHash,
          disabledAt: now,
        });
      }
    }
    return plan;
  }

  /**
   * A stored hash that cannot be parsed counts as "does not match". A busy password service does
   * not: during a demo reset that would rewrite the admin password and end its sessions.
   */
  private matches(passwordHash: string, password: string): Promise<boolean> {
    return this.passwords.verify(passwordHash, password).catch((error: unknown) => {
      if (error instanceof ServerBusyException) {
        throw error;
      }
      return false;
    });
  }

  private apply(
    tx: AppTransaction,
    snapshot: SeedSnapshot,
    plan: AccountPlan,
  ): Omit<SeedSummary, 'durationMs'> {
    const accountsCreated = this.repository.insertDemoAccounts(tx, plan.create);
    if (plan.adminPasswordUpdate) {
      const { userId, passwordHash } = plan.adminPasswordUpdate;
      this.repository.setPasswordHash(tx, userId, passwordHash);
      // SessionService uses the same connection, so this runs inside the transaction.
      this.sessions.revokeAllForUser(userId);
    }

    const unchanged = {
      snapshotVersion: snapshot.version,
      catalogSeeded: false,
      moviesInserted: 0,
      peopleInserted: 0,
      ratingsInserted: 0,
      reviewsInserted: 0,
      accountsCreated,
      adminPasswordChanged: plan.adminPasswordUpdate !== null,
    };
    if (this.repository.readSeedVersion(tx) === snapshot.version) {
      return unchanged;
    }

    const existingKeys = this.repository.findMovieKeys(tx);
    const missing = snapshot.movies.filter((movie) => !existingKeys.has(movie.id));
    const { movieIds, peopleInserted } = this.repository.insertCatalog(tx, missing);
    const { ratings, reviews } = this.syntheticActivity(tx, snapshot, movieIds);
    this.repository.insertRatings(tx, ratings);
    this.repository.insertReviews(tx, reviews);
    this.repository.refreshRatingAggregates(tx, [...movieIds.values()]);
    this.repository.writeSeedVersion(tx, snapshot.version);

    return {
      ...unchanged,
      catalogSeeded: true,
      moviesInserted: movieIds.size,
      peopleInserted,
      ratingsInserted: ratings.length,
      reviewsInserted: reviews.length,
    };
  }

  /** Synthetic ratings and reviews (see synthetic-activity.ts) for the movies just inserted. */
  private syntheticActivity(
    tx: AppTransaction,
    snapshot: SeedSnapshot,
    movieIds: ReadonlyMap<string, number>,
  ): { ratings: NewRating[]; reviews: NewReview[] } {
    const criticIds = new Map(
      this.repository
        .findDemoAccounts(
          CRITIC_ACCOUNTS.map((critic) => critic.email),
          tx,
        )
        .map((row) => [row.email, row.id]),
    );
    const critics = CRITIC_ACCOUNTS.map((critic) => {
      const id = criticIds.get(critic.email);
      if (id === undefined) {
        throw new Error(`Demo critic account ${critic.email} is missing`);
      }
      return id;
    });

    const activity = generateActivity(
      snapshot.movies.map((movie) => ({ wikidataId: movie.id, popularity: movie.sitelinks })),
      critics.length,
    );
    const ratings: NewRating[] = [];
    const reviews: NewReview[] = [];
    for (const [wikidataId, movieId] of movieIds) {
      const planned = activity.get(wikidataId)!;
      for (const { criticIndex, score } of planned.ratings) {
        ratings.push({ userId: critics[criticIndex]!, movieId, score });
      }
      for (const { criticIndex, body } of planned.reviews) {
        reviews.push({ userId: critics[criticIndex]!, movieId, body });
      }
    }
    return { ratings, reviews };
  }

  private finish(
    result: Omit<SeedSummary, 'durationMs'>,
    plan: AccountPlan,
    started: number,
  ): SeedSummary {
    const summary = { ...result, durationMs: Math.round(performance.now() - started) };
    if (summary.catalogSeeded) {
      this.logger.log(
        `Seeded snapshot ${summary.snapshotVersion}: ${summary.moviesInserted} movies, ` +
          `${summary.peopleInserted} people, ${summary.ratingsInserted} synthetic ratings and ` +
          `${summary.reviewsInserted} sample reviews in ${summary.durationMs} ms`,
      );
    } else {
      this.logger.log(
        `Seed snapshot ${summary.snapshotVersion} already applied (${summary.durationMs} ms)`,
      );
    }
    if (summary.adminPasswordChanged) {
      this.logger.log(`ADMIN_PASSWORD changed: updated ${DEMO_ADMIN_EMAIL} and ended its sessions`);
    }
    // Logged only after the commit, so the password shown is the one that was stored.
    if (plan.generatedAdminPassword) {
      this.logger.warn(
        `ADMIN_PASSWORD is not set, so ${DEMO_ADMIN_EMAIL} was created with the generated ` +
          `password "${plan.generatedAdminPassword}". It is shown only this once: sign in and ` +
          'keep it, or set ADMIN_PASSWORD and restart to replace it.',
      );
    }
    return summary;
  }
}

function generatePassword(): string {
  return randomBytes(GENERATED_ADMIN_PASSWORD_LENGTH)
    .toString('base64url')
    .slice(0, GENERATED_ADMIN_PASSWORD_LENGTH);
}
