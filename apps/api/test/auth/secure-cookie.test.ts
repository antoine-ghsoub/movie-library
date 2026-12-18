import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser, TEST_PASSWORD } from '../helpers/factories.js';
import { setCookieOf } from './set-cookie.js';

describe('session cookie with COOKIE_SECURE=true', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { COOKIE_SECURE: 'true' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('is named __Host-sid and is Secure, HttpOnly and SameSite=Strict, for Path=/ only', async () => {
    const user = createUser(t.db);

    const response = await anonymous(t)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: TEST_PASSWORD })
      .expect(200);

    const cookie = setCookieOf(response);
    expect(cookie.name).toBe('__Host-sid');
    expect(cookie.attributes).toMatchObject({
      secure: true,
      httponly: true,
      samesite: 'Strict',
      path: '/',
    });
    // A __Host- cookie must not have a Domain, or browsers reject it.
    expect(cookie.attributes).not.toHaveProperty('domain');
  });

  it('clears the __Host-sid cookie on logout, with the same attributes', async () => {
    const response = await anonymous(t).post('/api/v1/auth/logout').expect(204);

    expect(setCookieOf(response)).toMatchObject({
      name: '__Host-sid',
      value: '',
      attributes: { secure: true, httponly: true, samesite: 'Strict', path: '/' },
    });
  });
});
