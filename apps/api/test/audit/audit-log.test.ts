import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/common/audit/audit.service.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { auditLog, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser } from '../helpers/factories.js';

describe('GET /admin/audit-log', () => {
  let t: TestApp;
  let admin: Agent;
  let editor: UserRow;
  let ids: number[];

  beforeAll(async () => {
    t = await createTestApp();
    const adminUser = createUser(t.db, { role: 'admin', displayName: 'Ada Admin' });
    admin = loginAs(t, adminUser);
    editor = createUser(t.db, { role: 'editor', displayName: 'Eddie Editor' });

    const audit = t.app.get(AuditService);
    const entries = [
      { actor: editor, action: 'movie.create', entityType: 'movie', entityId: 1 },
      {
        actor: editor,
        action: 'movie.update',
        entityType: 'movie',
        entityId: 1,
        diff: { title: { from: 'Alien', to: 'Aliens' } },
        requestId: 'req-1',
      },
      { actor: adminUser, action: 'review.hide', entityType: 'review', entityId: 7 },
      { actor: null, action: 'demo.reset', entityType: 'demo', entityId: null },
      { actor: editor, action: 'movie.delete', entityType: 'movie', entityId: 2 },
    ];
    t.app.get(DatabaseService).transaction((tx) => {
      for (const entry of entries) {
        audit.record(tx, entry);
      }
    });
    ids = t.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .orderBy(asc(auditLog.id))
      .all()
      .map((row) => row.id);
  });

  afterAll(async () => {
    await t.close();
  });

  it('lists entries newest first, with the actor and the parsed diff', async () => {
    const response = await admin.get('/api/v1/admin/audit-log').expect(200);

    expect(response.body.total).toBe(5);
    expect(response.body.nextCursor).toBeNull();
    expect(response.body.items.map((item: { id: number }) => item.id)).toEqual([...ids].reverse());
    expect(response.body.items[3]).toEqual({
      id: ids[1],
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      actor: { id: editor.id, displayName: 'Eddie Editor' },
      action: 'movie.update',
      entityType: 'movie',
      entityId: 1,
      diff: { title: { from: 'Alien', to: 'Aliens' } },
      requestId: 'req-1',
    });
    expect(response.body.items[1]).toMatchObject({ action: 'demo.reset', actor: null, diff: null });
  });

  it('pages with the cursor without repeating or skipping entries', async () => {
    const seen: number[] = [];
    let cursor: string | null = null;
    do {
      const query: Record<string, string | number> = { limit: 2, ...(cursor ? { cursor } : {}) };
      const response = await admin.get('/api/v1/admin/audit-log').query(query).expect(200);
      expect(response.body.total).toBe(5);
      seen.push(...response.body.items.map((item: { id: number }) => item.id));
      cursor = response.body.nextCursor;
    } while (cursor);

    expect(seen).toEqual([...ids].reverse());
  });

  it('filters by action, entity type and actor, and counts the filtered total', async () => {
    const byAction = await admin
      .get('/api/v1/admin/audit-log')
      .query({ action: 'movie.update' })
      .expect(200);
    expect(byAction.body.items.map((item: { id: number }) => item.id)).toEqual([ids[1]]);

    const byType = await admin
      .get('/api/v1/admin/audit-log')
      .query({ entityType: 'movie', limit: 2 })
      .expect(200);
    expect(byType.body.total).toBe(3);
    expect(byType.body.items).toHaveLength(2);

    const byActor = await admin
      .get('/api/v1/admin/audit-log')
      .query({ actor: editor.id, entityType: 'movie' })
      .expect(200);
    expect(byActor.body.items.map((item: { action: string }) => item.action)).toEqual([
      'movie.delete',
      'movie.update',
      'movie.create',
    ]);
  });

  it('rejects malformed filters and foreign cursors with a problem', async () => {
    const badAction = await admin
      .get('/api/v1/admin/audit-log')
      .query({ action: 'DROP TABLE' })
      .expect(400);
    expect(badAction.body).toMatchObject({ status: 400 });

    const foreignCursor = Buffer.from(JSON.stringify({ s: '-year', v: 1999, id: 3 })).toString(
      'base64url',
    );
    const badCursor = await admin
      .get('/api/v1/admin/audit-log')
      .query({ cursor: foreignCursor })
      .expect(400);
    expect(badCursor.body.errors).toEqual([{ path: 'cursor', message: expect.any(String) }]);

    await admin.get('/api/v1/admin/audit-log').query({ actor: 0 }).expect(400);
    await admin.get('/api/v1/admin/audit-log').query({ sort: 'oldest' }).expect(400);
  });

  it('is for admins only', async () => {
    await anonymous(t).get('/api/v1/admin/audit-log').expect(401);
    await loginAs(t, 'member').get('/api/v1/admin/audit-log').expect(403);
    await loginAs(t, 'editor').get('/api/v1/admin/audit-log').expect(403);
  });
});
