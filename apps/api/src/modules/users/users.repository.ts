import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull, lt, max, sql, type SQL } from 'drizzle-orm';
import type { Role } from '../../common/domain.js';
import type { DbExecutor } from '../../db/connection.js';
import { DatabaseService } from '../../db/database.service.js';
import { sessions, users, type UserRow } from '../../db/schema.js';

/** A whole `users` row, password hash included: map it to a DTO, never return it as is. */
export type UserRecord = UserRow;

export type NewUser = Pick<UserRow, 'email' | 'displayName' | 'passwordHash' | 'role' | 'isDemo'>;

/** Columns an update may change. */
export type UserChanges = Partial<Pick<UserRow, 'role' | 'disabledAt' | 'passwordHash'>>;

/** A user as the admin screen lists it: no password hash, plus the latest session activity. */
export interface UserOverview {
  id: number;
  email: string;
  displayName: string;
  role: Role;
  isDemo: boolean;
  disabledAt: Date | null;
  createdAt: Date;
  lastSeenAt: Date | null;
}

export interface UserListFilter {
  /** Case-insensitive substring of the e-mail address or display name. */
  q?: string;
  role?: Role;
}

/**
 * All access to the `users` table. Methods that take a `DbExecutor` can run inside the caller's
 * transaction; the others read from the database directly.
 */
@Injectable()
export class UsersRepository {
  constructor(private readonly database: DatabaseService) {}

  findById(id: number, executor: DbExecutor = this.database.db): UserRow | undefined {
    return executor.select().from(users).where(eq(users.id, id)).get();
  }

  /** `email` must already be normalised (trimmed, lower-cased), as the DTOs do. */
  findByEmail(email: string): UserRow | undefined {
    return this.database.db.select().from(users).where(eq(users.email, email)).get();
  }

  count(executor: DbExecutor): number {
    return executor.select({ value: count() }).from(users).get()?.value ?? 0;
  }

  /** Admins who can still sign in. */
  countActiveAdmins(executor: DbExecutor): number {
    return (
      executor
        .select({ value: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), isNull(users.disabledAt)))
        .get()?.value ?? 0
    );
  }

  /** Throws a UNIQUE violation when the e-mail address is taken. */
  insert(executor: DbExecutor, user: NewUser): UserRow {
    return executor.insert(users).values(user).returning().get();
  }

  update(executor: DbExecutor, id: number, changes: UserChanges): void {
    executor.update(users).set(changes).where(eq(users.id, id)).run();
  }

  findOverview(id: number, executor: DbExecutor = this.database.db): UserOverview | undefined {
    return this.selectOverviews(executor).where(eq(users.id, id)).get();
  }

  /**
   * One page of users, newest first. Ids only grow (AUTOINCREMENT), so "newest first" is
   * descending id, and the keyset is the id alone: pass the last id of the previous page as
   * `beforeId`. Returns up to `limit + 1` rows, so the caller can tell whether a next page exists.
   */
  list(
    filter: UserListFilter,
    limit: number,
    beforeId: number | undefined,
  ): { rows: UserOverview[]; total: number } {
    const db = this.database.db;
    const conditions: SQL[] = [];
    if (filter.role) {
      conditions.push(eq(users.role, filter.role));
    }
    if (filter.q) {
      // instr() instead of LIKE: the search text needs no escaping of % and _. SQLite's lower()
      // folds ASCII letters only, which covers e-mail addresses and most display names.
      conditions.push(
        sql`(instr(lower(${users.email}), lower(${filter.q})) > 0
          or instr(lower(${users.displayName}), lower(${filter.q})) > 0)`,
      );
    }
    const where = and(...conditions);

    const total = db.select({ value: count() }).from(users).where(where).get()?.value ?? 0;
    const rows = this.selectOverviews(db)
      .where(and(where, beforeId === undefined ? undefined : lt(users.id, beforeId)))
      .orderBy(desc(users.id))
      .limit(limit + 1)
      .all();
    return { rows, total };
  }

  /**
   * Users joined with their newest `last_seen_at` over all sessions (null without a session).
   * A join rather than a correlated subquery in the column list: Drizzle leaves column names
   * unqualified there, so `users.id` inside the subquery would silently mean `sessions.id`.
   */
  private selectOverviews(executor: DbExecutor) {
    const activity = executor
      .select({ userId: sessions.userId, lastSeenAt: max(sessions.lastSeenAt).as('last_seen_at') })
      .from(sessions)
      .groupBy(sessions.userId)
      .as('activity');
    return executor
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isDemo: users.isDemo,
        disabledAt: users.disabledAt,
        createdAt: users.createdAt,
        lastSeenAt: activity.lastSeenAt,
      })
      .from(users)
      .leftJoin(activity, eq(activity.userId, users.id));
  }
}
