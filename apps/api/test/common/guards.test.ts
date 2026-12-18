import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SessionService } from '../../src/common/auth/session.service.js';
import { users } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser } from '../helpers/factories.js';
import { ProbeModule } from './probe.module.js';

const PROBE = '/api/v1/probe';

describe('global guards', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ imports: [ProbeModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  describe('SessionGuard', () => {
    it('lets anonymous callers reach @Public routes, with no user attached', async () => {
      await anonymous(t).get(`${PROBE}/public`).expect(200, { user: null });
    });

    it('still attaches the user on a @Public route when the cookie is valid', async () => {
      const user = createUser(t.db, { role: 'editor', displayName: 'Eddie' });

      const response = await loginAs(t, user).get(`${PROBE}/public`).expect(200);

      expect(response.body.user).toEqual({
        id: user.id,
        email: user.email,
        displayName: 'Eddie',
        role: 'editor',
        isDemo: false,
      });
    });

    it('requires a session on routes without an access decorator (deny by default)', async () => {
      const response = await anonymous(t).get(`${PROBE}/default`).expect(401);

      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({ status: 401, title: 'Unauthorized' });
    });

    it('rejects an unknown or malformed session cookie', async () => {
      await request(t.http).get(`${PROBE}/member`).set('Cookie', 'sid=nope').expect(401);
      await request(t.http)
        .get(`${PROBE}/member`)
        .set('Cookie', `sid=${'A'.repeat(43)}`)
        .expect(401);
    });

    it('rejects the session of a disabled user', async () => {
      const user = createUser(t.db);
      const agent = loginAs(t, user);
      await agent.get(`${PROBE}/member`).expect(200);

      t.db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, user.id)).run();

      await agent.get(`${PROBE}/member`).expect(401);
    });

    it('rejects an expired session', async () => {
      const user = createUser(t.db);
      const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
      const token = t.app.get(SessionService).create(user.id, eightDaysAgo);

      await request(t.http).get(`${PROBE}/member`).set('Cookie', `sid=${token}`).expect(401);
    });

    it('applies a role change on the very next request', async () => {
      const user = createUser(t.db, { role: 'member' });
      const agent = loginAs(t, user);
      await agent.get(`${PROBE}/editor`).expect(403);

      t.db.update(users).set({ role: 'editor' }).where(eq(users.id, user.id)).run();

      await agent.get(`${PROBE}/editor`).expect(200);
    });
  });

  describe('RolesGuard', () => {
    it.each([
      ['member', 'member', 200],
      ['member', 'editor', 403],
      ['member', 'admin', 403],
      ['editor', 'member', 200],
      ['editor', 'editor', 200],
      ['editor', 'admin', 403],
      ['admin', 'member', 200],
      ['admin', 'editor', 200],
      ['admin', 'admin', 200],
    ] as const)('%s on a @Roles(%s) route: %i', async (role, route, status) => {
      await loginAs(t, role).get(`${PROBE}/${route}`).expect(status);
    });

    it('answers 401, not 403, to anonymous callers', async () => {
      await anonymous(t).get(`${PROBE}/admin`).expect(401);
    });

    it('names the missing role in the problem detail', async () => {
      const response = await loginAs(t, 'member').get(`${PROBE}/admin`).expect(403);

      expect(response.body.detail).toBe('This action requires the admin role.');
    });
  });

  describe('CsrfGuard', () => {
    it('rejects unsafe methods without X-Requested-With, even on public routes', async () => {
      const response = await request(t.http).post(`${PROBE}/public`).expect(403);

      expect(response.body.detail).toMatch(/X-Requested-With/);
    });

    it('rejects a wrong X-Requested-With value', async () => {
      await request(t.http).post(`${PROBE}/public`).set('X-Requested-With', 'fetch').expect(403);
    });

    it('accepts the header without an Origin (same-origin fetch or a non-browser client)', async () => {
      await anonymous(t).post(`${PROBE}/public`).expect(200);
    });

    it('accepts a same-origin Origin header', async () => {
      await anonymous(t)
        .post(`${PROBE}/public`)
        .set('Host', 'movies.test:4100')
        .set('Origin', 'http://movies.test:4100')
        .expect(200);
    });

    it('rejects a cross-origin Origin header', async () => {
      const response = await anonymous(t)
        .post(`${PROBE}/public`)
        .set('Host', 'movies.test:4100')
        .set('Origin', 'http://evil.test')
        .expect(403);

      expect(response.body.detail).toBe('Cross-origin request rejected.');
    });

    it('does not check safe methods', async () => {
      await request(t.http).get(`${PROBE}/public`).set('Origin', 'http://evil.test').expect(200);
    });

    it('runs after the session check: anonymous unsafe calls get 401 first', async () => {
      await request(t.http).post(`${PROBE}/member`).expect(401);
    });

    it('lets a signed-in member with the header through', async () => {
      await loginAs(t, 'member').post(`${PROBE}/member`).expect(200);
    });
  });
});

describe('rate limiting', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { RATE_LIMIT_DISABLED: 'false' }, imports: [ProbeModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  it('answers 429 problem+json with Retry-After once a route limit is reached', async () => {
    await request(t.http).get(`${PROBE}/throttled`).expect(200);
    await request(t.http).get(`${PROBE}/throttled`).expect(200);

    const response = await request(t.http).get(`${PROBE}/throttled`).expect(429);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(response.body).toMatchObject({ status: 429, title: 'Too Many Requests' });
  });

  it('never limits the health probes', async () => {
    for (let i = 0; i < 130; i++) {
      await request(t.http).get('/health').expect(200);
    }
  });
});

describe('session cookie', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { COOKIE_SECURE: 'true' }, imports: [ProbeModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  it('is named __Host-sid when COOKIE_SECURE is on, and plain sid is then ignored', async () => {
    const user = createUser(t.db);
    const token = t.app.get(SessionService).create(user.id);

    await request(t.http).get(`${PROBE}/member`).set('Cookie', `sid=${token}`).expect(401);
    await request(t.http).get(`${PROBE}/member`).set('Cookie', `__Host-sid=${token}`).expect(200);
  });
});
