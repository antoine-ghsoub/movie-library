import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../../src/common/auth/csrf.guard.js';
import { PasswordService } from '../../src/common/auth/password.service.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import { sessions as sessionRows } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser, TEST_PASSWORD } from '../helpers/factories.js';
import { setCookieOf } from './set-cookie.js';

const LOGIN = '/api/v1/auth/login';
const LOGOUT = '/api/v1/auth/logout';
const ME = '/api/v1/auth/me';
const INVALID_CREDENTIALS = 'Wrong e-mail address or password.';

describe('auth sessions', () => {
  let t: TestApp;
  let sessions: SessionService;

  beforeAll(async () => {
    t = await createTestApp();
    sessions = t.app.get(SessionService);
  });

  afterAll(async () => {
    await t.close();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /auth/login', () => {
    it('signs in with the right password, sets the cookie and returns the user', async () => {
      const user = createUser(t.db, { role: 'editor', displayName: 'Eve' });
      const agent = anonymous(t);

      const response = await agent
        .post(LOGIN)
        .send({ email: user.email, password: TEST_PASSWORD })
        .expect(200);

      const expectedUser = {
        id: user.id,
        email: user.email,
        displayName: 'Eve',
        role: 'editor',
        isDemo: false,
      };
      expect(response.body).toEqual({ user: expectedUser });
      expect(setCookieOf(response)).toMatchObject({
        name: 'sid',
        attributes: { httponly: true, samesite: 'Strict', path: '/' },
      });
      await agent.get(ME).expect(200, { user: expectedUser });
    });

    it('ignores the case and surrounding spaces of the e-mail address', async () => {
      const user = createUser(t.db, { email: 'case@test.local' });

      const response = await anonymous(t)
        .post(LOGIN)
        .send({ email: '  CASE@Test.Local ', password: TEST_PASSWORD })
        .expect(200);

      expect(response.body.user.id).toBe(user.id);
    });

    it('answers the same 401 for a wrong password, an unknown e-mail and a disabled account', async () => {
      const user = createUser(t.db);
      const disabled = createUser(t.db, { disabled: true });

      const attempts = [
        { email: user.email, password: 'wrong password' },
        { email: 'nobody@test.local', password: TEST_PASSWORD },
        { email: disabled.email, password: TEST_PASSWORD },
      ];
      for (const attempt of attempts) {
        const response = await anonymous(t).post(LOGIN).send(attempt).expect(401);

        expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
        expect(response.body).toMatchObject({ status: 401, detail: INVALID_CREDENTIALS });
        expect(response.headers['set-cookie']).toBeUndefined();
      }
    });

    it('verifies a password hash even for an unknown e-mail (no timing difference)', async () => {
      const verify = vi.spyOn(t.app.get(PasswordService), 'verify');
      const hash = vi.spyOn(t.app.get(PasswordService), 'hash');

      await anonymous(t)
        .post(LOGIN)
        .send({ email: 'ghost@test.local', password: TEST_PASSWORD })
        .expect(401);

      // Against the dummy hash made at bootstrap: nothing is hashed per request.
      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith(expect.stringMatching(/^\$argon2id\$/), TEST_PASSWORD);
      expect(hash).not.toHaveBeenCalled();
    });

    it('revokes the session the caller already had', async () => {
      const first = createUser(t.db);
      const second = createUser(t.db);
      const oldToken = sessions.create(first.id);

      await request(t.http)
        .post(LOGIN)
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .set('Cookie', `sid=${oldToken}`)
        .send({ email: second.email, password: TEST_PASSWORD })
        .expect(200);

      expect(sessions.resolve(oldToken)).toBeNull();
    });

    it('keeps the current session when the attempt fails', async () => {
      const user = createUser(t.db);
      const token = sessions.create(user.id);

      await request(t.http)
        .post(LOGIN)
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .set('Cookie', `sid=${token}`)
        .send({ email: user.email, password: 'wrong password' })
        .expect(401);

      expect(sessions.resolve(token)?.id).toBe(user.id);
    });

    it.each([
      ['no body', {}],
      ['an invalid e-mail address', { email: 'nope', password: TEST_PASSWORD }],
      ['an empty password', { email: 'a@test.local', password: '' }],
      ['an unknown field', { email: 'a@test.local', password: TEST_PASSWORD, remember: true }],
    ])('rejects %s with 400', async (_name, body) => {
      const response = await anonymous(t).post(LOGIN).send(body).expect(400);

      expect(response.body.errors.length).toBeGreaterThan(0);
    });

    it('keeps the 50 newest sessions of an account, like a shared demo account', async () => {
      const user = createUser(t.db, { isDemo: true });
      const other = createUser(t.db);
      const othersToken = sessions.create(other.id);

      const tokens: string[] = [];
      for (let i = 0; i < 51; i++) {
        const response = await anonymous(t)
          .post(LOGIN)
          .send({ email: user.email, password: TEST_PASSWORD })
          .expect(200);
        tokens.push(setCookieOf(response).value);
      }

      const rows = t.db.select().from(sessionRows).where(eq(sessionRows.userId, user.id)).all();
      expect(rows).toHaveLength(50);
      expect(sessions.resolve(tokens[0]!)).toBeNull();
      expect(sessions.resolve(tokens[1]!)?.id).toBe(user.id);
      expect(sessions.resolve(tokens[50]!)?.id).toBe(user.id);
      expect(sessions.resolve(othersToken)?.id).toBe(other.id);
    });

    it('requires the CSRF header (login CSRF)', async () => {
      const user = createUser(t.db);

      await request(t.http)
        .post(LOGIN)
        .send({ email: user.email, password: TEST_PASSWORD })
        .expect(403);
    });
  });

  describe('POST /auth/logout', () => {
    it('ends the session and clears the cookie', async () => {
      const user = createUser(t.db);
      const token = sessions.create(user.id);

      const response = await request(t.http)
        .post(LOGOUT)
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .set('Cookie', `sid=${token}`)
        .expect(204);

      expect(sessions.resolve(token)).toBeNull();
      const cookie = setCookieOf(response);
      expect(cookie).toMatchObject({ name: 'sid', value: '' });
      expect(new Date(String(cookie.attributes.expires)).getTime()).toBeLessThan(Date.now());
      expect(cookie.attributes).toMatchObject({ httponly: true, samesite: 'Strict', path: '/' });
    });

    it('signs out an agent that signed in through the login route', async () => {
      const user = createUser(t.db);
      const agent = anonymous(t);
      await agent.post(LOGIN).send({ email: user.email, password: TEST_PASSWORD }).expect(200);

      await agent.post(LOGOUT).expect(204);

      await agent.get(ME).expect(200, { user: null });
    });

    it('answers 204 without a session, and when repeated', async () => {
      await anonymous(t).post(LOGOUT).expect(204);
      await anonymous(t).post(LOGOUT).expect(204);
      await anonymous(t).post(LOGOUT).set('Cookie', 'sid=garbage').expect(204);
    });

    it('requires the CSRF header', async () => {
      await request(t.http).post(LOGOUT).expect(403);
    });
  });

  describe('GET /auth/me', () => {
    it('returns null for anonymous callers and unknown session cookies, with 200', async () => {
      await anonymous(t).get(ME).expect(200, { user: null });
      await request(t.http)
        .get(ME)
        .set('Cookie', `sid=${'A'.repeat(43)}`)
        .expect(200, { user: null });
    });

    it('returns the signed-in user, without any other field', async () => {
      const user = createUser(t.db, { role: 'admin', isDemo: true, displayName: 'Root' });

      const response = await loginAs(t, user).get(ME).expect(200);

      expect(response.body).toEqual({
        user: { id: user.id, email: user.email, displayName: 'Root', role: 'admin', isDemo: true },
      });
    });
  });
});
