import { ForbiddenException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuthUser } from '../../src/common/auth/auth-user.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import { auditLog, users, type UserRow } from '../../src/db/schema.js';
import { UsersService } from '../../src/modules/users/users.service.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser, TEST_PASSWORD } from '../helpers/factories.js';

const USERS = '/api/v1/admin/users';
const MISSING_ID = 987654321;

const ADMIN_USER_KEYS = [
  'createdAt',
  'disabledAt',
  'displayName',
  'email',
  'id',
  'isDemo',
  'lastSeenAt',
  'role',
];

describe('user administration', () => {
  let t: TestApp;
  let sessions: SessionService;
  let admin: UserRow;
  let asAdmin: Agent;

  beforeAll(async () => {
    t = await createTestApp();
    sessions = t.app.get(SessionService);
    admin = createUser(t.db, { role: 'admin' });
    asAdmin = loginAs(t, admin);
  });

  afterAll(async () => {
    await t.close();
  });

  const userRow = (id: number) => t.db.select().from(users).where(eq(users.id, id)).get();
  const auditFor = (id: number) =>
    t.db.select().from(auditLog).where(eq(auditLog.entityId, id)).orderBy(desc(auditLog.id)).all();

  it('is for admins only', async () => {
    await anonymous(t).get(USERS).expect(401);
    await loginAs(t, 'member').get(USERS).expect(403);
    await loginAs(t, 'editor').get(USERS).expect(403);
  });

  describe('GET /admin/users', () => {
    it('lists users newest first, page by page, with a total', async () => {
      const created = [1, 2, 3, 4, 5].map((n) =>
        createUser(t.db, { email: `paging-${n}@list.test` }),
      );
      const newestFirst = created.map((user) => user.id).reverse();

      const seen: number[] = [];
      let cursor: string | null = null;
      do {
        const response: Response = await asAdmin
          .get(USERS)
          .query({ q: 'paging-', limit: 2, ...(cursor ? { cursor } : {}) })
          .expect(200);
        expect(response.body.total).toBe(5);
        seen.push(...response.body.items.map((item: { id: number }) => item.id));
        cursor = response.body.nextCursor;
      } while (cursor);

      expect(seen).toEqual(newestFirst);
    });

    it('returns exactly the admin fields: never a password hash', async () => {
      const user = createUser(t.db, { email: 'fields@list.test', isDemo: true, disabled: true });
      sessions.create(user.id);

      const response = await asAdmin.get(USERS).query({ q: 'fields@list.test' }).expect(200);

      expect(response.body.items).toHaveLength(1);
      const [item] = response.body.items;
      expect(Object.keys(item).sort()).toEqual(ADMIN_USER_KEYS);
      expect(item).toMatchObject({
        id: user.id,
        email: 'fields@list.test',
        isDemo: true,
        disabledAt: user.disabledAt?.toISOString(),
        createdAt: user.createdAt.toISOString(),
        lastSeenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      });
      expect(JSON.stringify(response.body)).not.toContain('$argon2');
    });

    it('reports lastSeenAt as null for a user without sessions', async () => {
      createUser(t.db, { email: 'never-seen@list.test' });

      const response = await asAdmin.get(USERS).query({ q: 'never-seen' }).expect(200);

      expect(response.body.items[0].lastSeenAt).toBeNull();
    });

    it('filters by a case-insensitive substring of the e-mail address or display name', async () => {
      const byEmail = createUser(t.db, { email: 'quartz.miller@list.test' });
      const byName = createUser(t.db, { displayName: 'Ada QUARTZ' });
      createUser(t.db, { email: 'unrelated@list.test' });

      const response = await asAdmin.get(USERS).query({ q: 'Quartz' }).expect(200);

      expect(response.body.items.map((item: { id: number }) => item.id)).toEqual([
        byName.id,
        byEmail.id,
      ]);
      expect(response.body.total).toBe(2);
    });

    it('treats % and _ in the search text literally', async () => {
      createUser(t.db, { email: 'percent@list.test', displayName: '100% Real' });

      const literal = await asAdmin.get(USERS).query({ q: '100%' }).expect(200);
      const wildcard = await asAdmin.get(USERS).query({ q: '%' }).expect(200);

      expect(literal.body.total).toBe(1);
      expect(wildcard.body.total).toBe(1);
    });

    it('filters by role, combined with q', async () => {
      const editor = createUser(t.db, { role: 'editor', email: 'role-filter-editor@list.test' });
      createUser(t.db, { role: 'member', email: 'role-filter-member@list.test' });

      const response = await asAdmin
        .get(USERS)
        .query({ q: 'role-filter', role: 'editor' })
        .expect(200);

      expect(response.body.items.map((item: { id: number }) => item.id)).toEqual([editor.id]);
    });

    it.each([
      ['an unknown role', { role: 'owner' }, 'role'],
      ['a limit above 60', { limit: 61 }, 'limit'],
      ['an empty search text', { q: '' }, 'q'],
      ['an unknown parameter', { sort: 'email' }, 'sort'],
      ['a malformed cursor', { cursor: 'not a cursor!' }, 'cursor'],
    ])('rejects %s with 400', async (_name, query, path) => {
      const response = await asAdmin.get(USERS).query(query).expect(400);

      expect(response.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ path })]),
      );
    });
  });

  describe('PATCH /admin/users/:id', () => {
    it('changes the role, audits it and ends the user’s sessions', async () => {
      const user = createUser(t.db, { role: 'member' });
      const usersAgent = loginAs(t, user);
      await usersAgent.get('/api/v1/auth/me').expect(200);

      const response = await asAdmin
        .patch(`${USERS}/${user.id}`)
        .set('X-Request-Id', 'promote-1')
        .send({ role: 'editor' })
        .expect(200);

      expect(response.body).toMatchObject({ id: user.id, role: 'editor', lastSeenAt: null });
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_USER_KEYS);
      expect(userRow(user.id)?.role).toBe('editor');
      expect(auditFor(user.id)).toEqual([
        expect.objectContaining({
          actorId: admin.id,
          action: 'user.role_change',
          entityType: 'user',
          entityId: user.id,
          diff: { role: { from: 'member', to: 'editor' } },
          requestId: 'promote-1',
        }),
      ]);
      await usersAgent.get('/api/v1/auth/me').expect(200, { user: null });
    });

    it('disables an account: audited, signed out everywhere, and unable to sign in', async () => {
      const user = createUser(t.db);
      const token = sessions.create(user.id);

      const response = await asAdmin
        .patch(`${USERS}/${user.id}`)
        .send({ disabled: true })
        .expect(200);

      const disabledAt = userRow(user.id)?.disabledAt;
      expect(disabledAt).toBeInstanceOf(Date);
      expect(response.body.disabledAt).toBe(disabledAt?.toISOString());
      expect(auditFor(user.id)).toEqual([
        expect.objectContaining({
          action: 'user.disable',
          diff: { disabledAt: { from: null, to: disabledAt?.toISOString() } },
        }),
      ]);
      expect(sessions.resolve(token)).toBeNull();
      await anonymous(t)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: TEST_PASSWORD })
        .expect(401);
    });

    it('enables a disabled account again, audited', async () => {
      const user = createUser(t.db, { disabled: true });
      const disabledAt = userRow(user.id)?.disabledAt?.toISOString();

      const response = await asAdmin
        .patch(`${USERS}/${user.id}`)
        .send({ disabled: false })
        .expect(200);

      expect(response.body.disabledAt).toBeNull();
      expect(auditFor(user.id)).toEqual([
        expect.objectContaining({
          action: 'user.enable',
          diff: { disabledAt: { from: disabledAt, to: null } },
        }),
      ]);
      await anonymous(t)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: TEST_PASSWORD })
        .expect(200);
    });

    it('writes one audit entry per change when role and status change together', async () => {
      const user = createUser(t.db, { role: 'editor' });

      await asAdmin
        .patch(`${USERS}/${user.id}`)
        .send({ role: 'member', disabled: true })
        .expect(200);

      expect(auditFor(user.id).map((entry) => entry.action)).toEqual([
        'user.disable',
        'user.role_change',
      ]);
    });

    it('changes nothing, audits nothing and keeps sessions when values are already set', async () => {
      const user = createUser(t.db, { role: 'editor' });
      const token = sessions.create(user.id);

      await asAdmin
        .patch(`${USERS}/${user.id}`)
        .send({ role: 'editor', disabled: false })
        .expect(200);
      await asAdmin.patch(`${USERS}/${user.id}`).send({}).expect(200);

      expect(auditFor(user.id)).toEqual([]);
      expect(sessions.resolve(token)?.id).toBe(user.id);
    });

    it('lets an admin demote another admin', async () => {
      const otherAdmin = createUser(t.db, { role: 'admin' });

      await asAdmin.patch(`${USERS}/${otherAdmin.id}`).send({ role: 'editor' }).expect(200);

      expect(userRow(otherAdmin.id)?.role).toBe('editor');
    });

    it.each([
      ['change their own role', { role: 'editor' }],
      ['disable themself', { disabled: true }],
    ])('refuses (403) to let an admin %s', async (_name, body) => {
      const response = await asAdmin.patch(`${USERS}/${admin.id}`).send(body).expect(403);

      expect(response.body).toMatchObject({
        status: 403,
        detail: 'You cannot change your own role or disable your own account.',
      });
      expect(userRow(admin.id)).toMatchObject({ role: 'admin', disabledAt: null });
      expect(auditFor(admin.id)).toEqual([]);
    });

    it.each([
      ['promote', { role: 'editor' }],
      ['disable', { disabled: true }],
    ])('refuses (403) to %s a demo account', async (_name, body) => {
      const demo = createUser(t.db, { role: 'member', isDemo: true });
      const token = sessions.create(demo.id);

      const response = await asAdmin.patch(`${USERS}/${demo.id}`).send(body).expect(403);

      expect(response.body.detail).toBe('Demo accounts are shared and cannot be changed.');
      expect(userRow(demo.id)).toMatchObject({ role: 'member', disabledAt: null });
      expect(auditFor(demo.id)).toEqual([]);
      expect(sessions.resolve(token)).not.toBeNull();
    });

    it('answers 404 for an unknown user', async () => {
      const response = await asAdmin
        .patch(`${USERS}/${MISSING_ID}`)
        .send({ role: 'editor' })
        .expect(404);

      expect(response.body).toMatchObject({ status: 404, detail: 'User not found.' });
    });

    it.each([
      ['an unknown role', { role: 'owner' }, 'role'],
      ['a non-boolean disabled', { disabled: 'yes' }, 'disabled'],
      ['an unknown field', { email: 'new@list.test' }, 'email'],
    ])('rejects %s with 400', async (_name, body, path) => {
      const user = createUser(t.db);

      const response = await asAdmin.patch(`${USERS}/${user.id}`).send(body).expect(400);

      expect(response.body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ path })]),
      );
    });

    it('rejects an id that is not a positive integer with 400', async () => {
      await asAdmin.patch(`${USERS}/abc`).send({ role: 'editor' }).expect(400);
    });
  });

  describe('DELETE /admin/users/:id/sessions', () => {
    it('ends every session of the user and audits how many', async () => {
      const user = createUser(t.db);
      const tokens = [sessions.create(user.id), sessions.create(user.id)];
      const adminToken = sessions.create(admin.id);

      await asAdmin
        .delete(`${USERS}/${user.id}/sessions`)
        .set('X-Request-Id', 'kick-1')
        .expect(204);

      expect(tokens.map((token) => sessions.resolve(token))).toEqual([null, null]);
      expect(sessions.resolve(adminToken)).not.toBeNull();
      expect(auditFor(user.id)).toEqual([
        expect.objectContaining({
          actorId: admin.id,
          action: 'user.sessions_revoke',
          entityType: 'user',
          diff: { sessions: { from: 2, to: 0 } },
          requestId: 'kick-1',
        }),
      ]);
    });

    it('is allowed on demo accounts', async () => {
      const demo = createUser(t.db, { isDemo: true });
      const token = sessions.create(demo.id);

      await asAdmin.delete(`${USERS}/${demo.id}/sessions`).expect(204);

      expect(sessions.resolve(token)).toBeNull();
    });

    it('answers 404 for an unknown user, without an audit entry', async () => {
      await asAdmin.delete(`${USERS}/${MISSING_ID}/sessions`).expect(404);

      expect(auditFor(MISSING_ID)).toEqual([]);
    });
  });
});

describe('the last active admin', () => {
  let t: TestApp;
  let service: UsersService;

  beforeAll(async () => {
    t = await createTestApp();
    service = t.app.get(UsersService);
  });

  afterAll(async () => {
    await t.close();
  });

  const asAuthUser = (user: UserRow): AuthUser => ({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    isDemo: user.isDemo,
  });

  // Over HTTP the caller is always an active admin, so a target admin is never the last one. The
  // rule matters when two admins demote each other at the same moment: the second request has
  // already passed the role check when the first one commits. That is replayed here by demoting
  // the caller in the database, then calling the service as the (now stale) admin.
  it.each([
    ['demoted', { role: 'member' as const }],
    ['disabled', { disabled: true }],
  ])('cannot be %s', (_name, request) => {
    const caller = createUser(t.db, { role: 'admin' });
    const lastAdmin = createUser(t.db, { role: 'admin' });
    t.db.update(users).set({ role: 'editor' }).where(eq(users.id, caller.id)).run();

    expect(() => service.update(asAuthUser(caller), lastAdmin.id, request, 'race-1')).toThrow(
      new ForbiddenException('This is the last active admin. Make another user an admin first.'),
    );
    expect(t.db.select().from(users).where(eq(users.id, lastAdmin.id)).get()).toMatchObject({
      role: 'admin',
      disabledAt: null,
    });
    expect(t.db.select().from(auditLog).all()).toEqual([]);

    // Clean up for the next case: this admin must not count as a second one there.
    t.db.update(users).set({ role: 'member' }).where(eq(users.id, lastAdmin.id)).run();
  });

  it('does not count disabled admins as active', () => {
    const caller = createUser(t.db, { role: 'editor' });
    const lastAdmin = createUser(t.db, { role: 'admin' });
    createUser(t.db, { role: 'admin', disabled: true });

    expect(() =>
      service.update(asAuthUser(caller), lastAdmin.id, { role: 'editor' }, 'race-2'),
    ).toThrow(ForbiddenException);
  });
});
