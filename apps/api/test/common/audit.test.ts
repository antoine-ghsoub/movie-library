import { count, desc, eq, min } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_LOG_MAX_ROWS, AuditService } from '../../src/common/audit/audit.service.js';
import { diffFields } from '../../src/common/audit/diff-fields.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { auditLog, movies } from '../../src/db/schema.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createUser } from '../helpers/factories.js';

describe('AuditService', () => {
  let t: TestApp;
  let audit: AuditService;
  let database: DatabaseService;

  beforeAll(async () => {
    t = await createTestApp();
    audit = t.app.get(AuditService);
    database = t.app.get(DatabaseService);
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(() => {
    t.db.delete(auditLog).run();
  });

  it('records an entry with its diff in the caller’s transaction', () => {
    const editor = createUser(t.db, { role: 'editor' });
    const movie = createMovie(t.db, { title: 'Alien' });

    database.transaction((tx) => {
      tx.update(movies).set({ title: 'Aliens' }).where(eq(movies.id, movie.id)).run();
      audit.record(tx, {
        actor: editor,
        action: 'movie.update',
        entityType: 'movie',
        entityId: movie.id,
        diff: diffFields({ title: movie.title }, { title: 'Aliens' }),
        requestId: 'req-42',
      });
    });

    expect(t.db.select().from(auditLog).all()).toEqual([
      {
        id: expect.any(Number),
        createdAt: expect.any(Date),
        actorId: editor.id,
        action: 'movie.update',
        entityType: 'movie',
        entityId: movie.id,
        diff: { title: { from: 'Alien', to: 'Aliens' } },
        requestId: 'req-42',
      },
    ]);
  });

  it('writes nothing when the transaction rolls back', () => {
    const movie = createMovie(t.db, { title: 'Alien' });

    expect(() =>
      database.transaction((tx) => {
        tx.update(movies).set({ title: 'Aliens' }).where(eq(movies.id, movie.id)).run();
        audit.record(tx, {
          actor: null,
          action: 'movie.update',
          entityType: 'movie',
          entityId: movie.id,
        });
        throw new Error('validation failed after the write');
      }),
    ).toThrow('validation failed');

    expect(t.db.select().from(auditLog).all()).toEqual([]);
    expect(t.db.select().from(movies).where(eq(movies.id, movie.id)).get()?.title).toBe('Alien');
  });

  it(`keeps only the newest ${AUDIT_LOG_MAX_ROWS} entries`, () => {
    database.transaction((tx) => {
      for (let i = 0; i < AUDIT_LOG_MAX_ROWS + 5; i++) {
        audit.record(tx, { actor: null, action: 'test.entry', entityType: 'test', entityId: i });
      }
    });

    const [stats] = t.db
      .select({ rows: count(), oldestId: min(auditLog.id) })
      .from(auditLog)
      .all();
    const newest = t.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(1).get();
    expect(stats?.rows).toBe(AUDIT_LOG_MAX_ROWS);
    expect(newest?.entityId).toBe(AUDIT_LOG_MAX_ROWS + 4);
    expect(newest && stats ? newest.id - (stats.oldestId ?? 0) + 1 : 0).toBe(AUDIT_LOG_MAX_ROWS);
  });
});
