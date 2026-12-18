import { count, desc, eq, gt, isNotNull, max, min, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/common/audit/audit.service.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import { SEED_VERSION_KEY } from '../../src/common/domain.js';
import type { AppDatabase } from '../../src/db/connection.js';
import { DatabaseService } from '../../src/db/database.service.js';
import {
  appMeta,
  auditLog,
  movies,
  ratings,
  reviews,
  sessions,
  users,
  watchlistItems,
  type UserRow,
} from '../../src/db/schema.js';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EDITOR_EMAIL,
  DEMO_MEMBER_EMAIL,
} from '../../src/seed/demo-accounts.js';
import { loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createReview, createUser } from '../helpers/factories.js';

function countRows(db: AppDatabase, table: typeof movies | typeof ratings | typeof reviews) {
  return db.select({ value: count() }).from(table).get()?.value ?? 0;
}

function userByEmail(db: AppDatabase, email: string): UserRow | undefined {
  return db.select().from(users).where(eq(users.email, email)).get();
}

function sessionsOf(db: AppDatabase, userId: number): number {
  return (
    db.select({ value: count() }).from(sessions).where(eq(sessions.userId, userId)).get()?.value ??
    0
  );
}

describe('POST /admin/reset-demo', () => {
  let t: TestApp;
  let caller: Agent;
  let demoAdmin: UserRow;
  let seeded: { movies: number; ratings: number; reviews: number; maxMovieId: number };
  let firstMovie: { id: number; title: string; wikidataId: string | null };

  beforeAll(async () => {
    t = await createTestApp({ env: { SEED_ON_START: 'true' } });
    demoAdmin = userByEmail(t.db, DEMO_ADMIN_EMAIL)!;
    caller = loginAs(t, demoAdmin);
    seeded = {
      movies: countRows(t.db, movies),
      ratings: countRows(t.db, ratings),
      reviews: countRows(t.db, reviews),
      maxMovieId: t.db
        .select({ value: max(movies.id) })
        .from(movies)
        .get()!.value!,
    };
    firstMovie = t.db.select().from(movies).orderBy(movies.id).limit(1).get()!;
  });

  afterAll(async () => {
    await t.close();
  });

  /** Movies whose updated_at differs from created_at: none, until someone edits one. */
  const editedMovies = () =>
    t.db.all(sql`select id from movies where updated_at != created_at`) as unknown[];

  it('seeds movies that do not look edited (the rating aggregates are not an edit)', () => {
    expect(seeded.ratings).toBeGreaterThan(0);
    expect(editedMovies()).toEqual([]);
  });

  it('wipes user content and other accounts, keeps demo accounts and admins, and reseeds', async () => {
    const demoHashes = [DEMO_MEMBER_EMAIL, DEMO_EDITOR_EMAIL, DEMO_ADMIN_EMAIL].map(
      (email) => userByEmail(t.db, email)!.passwordHash,
    );
    const visitor = createUser(t.db, { email: 'visitor@example.test' });
    const otherAdmin = createUser(t.db, { role: 'admin', email: 'second-admin@example.test' });
    const demoMember = userByEmail(t.db, DEMO_MEMBER_EMAIL)!;
    t.app.get(SessionService).create(demoMember.id);
    t.app.get(SessionService).create(otherAdmin.id);

    const extra = createMovie(t.db, { title: 'Added by an editor' });
    createRating(t.db, { movieId: extra.id, userId: visitor.id, score: 3 });
    createReview(t.db, { movieId: firstMovie.id, userId: visitor.id });
    t.db.insert(watchlistItems).values({ userId: demoMember.id, movieId: firstMovie.id }).run();
    t.db.update(movies).set({ title: 'Edited' }).where(eq(movies.id, firstMovie.id)).run();
    const second = t.db.select().from(movies).where(gt(movies.id, firstMovie.id)).limit(1).get()!;
    t.db.update(movies).set({ deletedAt: new Date() }).where(eq(movies.id, second.id)).run();
    t.app
      .get(DatabaseService)
      .transaction((tx) =>
        t.app
          .get(AuditService)
          .record(tx, { actor: null, action: 'movie.update', entityType: 'movie', entityId: 1 }),
      );

    await caller.post('/api/v1/admin/reset-demo').expect(204);

    // Accounts: the visitor is gone; demo accounts (same passwords) and admins remain.
    expect(userByEmail(t.db, 'visitor@example.test')).toBeUndefined();
    expect(userByEmail(t.db, 'second-admin@example.test')).toBeDefined();
    expect(
      [DEMO_MEMBER_EMAIL, DEMO_EDITOR_EMAIL, DEMO_ADMIN_EMAIL].map(
        (email) => userByEmail(t.db, email)?.passwordHash,
      ),
    ).toEqual(demoHashes);

    // Sessions: only the caller stays signed in.
    expect(sessionsOf(t.db, demoAdmin.id)).toBe(1);
    expect(sessionsOf(t.db, demoMember.id)).toBe(0);
    expect(sessionsOf(t.db, otherAdmin.id)).toBe(0);
    await caller.get('/api/v1/admin/stats').expect(200);

    // Catalog and activity: exactly the seed again, under new ids (old ids are never reused).
    expect(countRows(t.db, movies)).toBe(seeded.movies);
    expect(countRows(t.db, ratings)).toBe(seeded.ratings);
    expect(countRows(t.db, reviews)).toBe(seeded.reviews);
    expect(t.db.select().from(watchlistItems).all()).toEqual([]);
    expect(t.db.select().from(movies).where(isNotNull(movies.deletedAt)).all()).toEqual([]);
    expect(
      t.db
        .select({ value: min(movies.id) })
        .from(movies)
        .get()?.value,
    ).toBeGreaterThan(seeded.maxMovieId);
    const restored = t.db
      .select()
      .from(movies)
      .where(eq(movies.wikidataId, firstMovie.wikidataId!))
      .get();
    expect(restored?.title).toBe(firstMovie.title);
    expect(
      t.db.all(sql`
        select m.id from movies m
        where m.rating_count != (select count(*) from ratings r where r.movie_id = m.id)
      `),
    ).toEqual([]);
    expect(editedMovies()).toEqual([]);
    expect(
      t.db.select().from(appMeta).where(eq(appMeta.key, SEED_VERSION_KEY)).get()?.value,
    ).toMatch(/^\d{4}-\d{2}-\d{2}:/);
  });

  it('keeps the audit log and records the reset with the caller and request id', async () => {
    const response = await caller
      .post('/api/v1/admin/reset-demo')
      .set('X-Request-Id', 'reset-request-1')
      .expect(204);
    expect(response.text).toBe('');

    const entries = t.db.select().from(auditLog).orderBy(desc(auditLog.id)).all();
    expect(entries[0]).toMatchObject({
      actorId: demoAdmin.id,
      action: 'demo.reset',
      entityType: 'demo',
      entityId: null,
      requestId: 'reset-request-1',
    });
    expect(entries.filter((entry) => entry.action === 'demo.reset')).toHaveLength(2);
    expect(entries.some((entry) => entry.action === 'movie.update')).toBe(true);
  });
});
