import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../../src/common/auth/csrf.guard.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import { users, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser, TEST_PASSWORD } from '../helpers/factories.js';

const PASSWORD = '/api/v1/auth/password';
const LOGIN = '/api/v1/auth/login';
const NEW_PASSWORD = 'a brand new password';

describe('PATCH /auth/password', () => {
  let t: TestApp;
  let sessions: SessionService;

  beforeAll(async () => {
    t = await createTestApp();
    sessions = t.app.get(SessionService);
  });

  afterAll(async () => {
    await t.close();
  });

  const storedHash = (user: UserRow) =>
    t.db.select().from(users).where(eq(users.id, user.id)).get()?.passwordHash;

  /** A PATCH sent with an explicit session token, so the test can check that token afterwards. */
  const changeWith = (token: string, body: object) =>
    request(t.http)
      .patch(PASSWORD)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `sid=${token}`)
      .send(body);

  it('changes the password: the new one signs in, the old one no longer does', async () => {
    const user = createUser(t.db);

    await loginAs(t, user)
      .patch(PASSWORD)
      .send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD })
      .expect(204);

    await anonymous(t).post(LOGIN).send({ email: user.email, password: TEST_PASSWORD }).expect(401);
    await anonymous(t).post(LOGIN).send({ email: user.email, password: NEW_PASSWORD }).expect(200);
    expect(storedHash(user)).toMatch(/^\$argon2id\$/);
  });

  it('ends every other session of the user and keeps the current one', async () => {
    const user = createUser(t.db);
    const someoneElse = createUser(t.db);
    const current = sessions.create(user.id);
    const otherDevice = sessions.create(user.id);
    const othersSession = sessions.create(someoneElse.id);

    await changeWith(current, { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD }).expect(
      204,
    );

    expect(sessions.resolve(current)?.id).toBe(user.id);
    expect(sessions.resolve(otherDevice)).toBeNull();
    expect(sessions.resolve(othersSession)?.id).toBe(someoneElse.id);
  });

  it('answers 400 on currentPassword when it is wrong, and changes nothing', async () => {
    const user = createUser(t.db);
    const before = storedHash(user);
    const current = sessions.create(user.id);
    const otherDevice = sessions.create(user.id);

    const response = await changeWith(current, {
      currentPassword: 'not my password',
      newPassword: NEW_PASSWORD,
    }).expect(400);

    expect(response.body).toMatchObject({
      status: 400,
      detail: 'The current password is wrong.',
      errors: [{ path: 'currentPassword', message: 'currentPassword is wrong' }],
    });
    expect(storedHash(user)).toBe(before);
    expect(sessions.resolve(otherDevice)).not.toBeNull();
  });

  it('refuses demo accounts with 403: their password is shared', async () => {
    const demo = createUser(t.db, { isDemo: true });
    const before = storedHash(demo);

    const response = await loginAs(t, demo)
      .patch(PASSWORD)
      .send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD })
      .expect(403);

    expect(response.body.detail).toBe(
      'Demo accounts are shared, so their password cannot be changed.',
    );
    expect(storedHash(demo)).toBe(before);
  });

  it.each([
    ['a new password shorter than 10 characters', { newPassword: 'short' }, 'newPassword'],
    ['a missing current password', { currentPassword: undefined }, 'currentPassword'],
    ['an unknown field', { confirmPassword: NEW_PASSWORD }, 'confirmPassword'],
  ])('rejects %s with 400', async (_name, overrides, path) => {
    const body = { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD, ...overrides };

    const response = await loginAs(t, 'member').patch(PASSWORD).send(body).expect(400);

    expect(response.body.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ path })]),
    );
  });

  it('requires a session', async () => {
    await anonymous(t)
      .patch(PASSWORD)
      .send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD })
      .expect(401);
  });
});
