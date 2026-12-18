// The throttle presets of the auth routes (src/common/security/throttle.ts), with the limiter on.
// TRUST_PROXY makes the app read the client IP from X-Forwarded-For, so one test can play
// several clients. Every limit is per route, so the three routes do not share a budget.
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser, TEST_PASSWORD } from '../helpers/factories.js';

const ATTACKER_IP = '203.0.113.10';
const VICTIM_IP = '198.51.100.20';

function expectTooManyRequests(response: Response): void {
  expect(response.status).toBe(429);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  expect(response.body).toMatchObject({ status: 429, title: 'Too Many Requests' });
}

describe('auth rate limits', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { RATE_LIMIT_DISABLED: 'false', TRUST_PROXY: 'true' } });
  });

  afterAll(async () => {
    await t.close();
  });

  describe('POST /auth/login: 5 per minute per IP and e-mail address', () => {
    const login = (ip: string, email: string, password: string) =>
      anonymous(t).post('/api/v1/auth/login').set('X-Forwarded-For', ip).send({ email, password });

    it('limits one IP guessing one account, without locking the owner out elsewhere', async () => {
      const victim = createUser(t.db, { email: 'victim@test.local' });
      for (let attempt = 1; attempt <= 5; attempt++) {
        await login(ATTACKER_IP, victim.email, `guess ${attempt}`).expect(401);
      }

      expectTooManyRequests(await login(ATTACKER_IP, victim.email, TEST_PASSWORD));
      // The same address in another case or with spaces is the same key.
      expectTooManyRequests(await login(ATTACKER_IP, '  VICTIM@test.local ', TEST_PASSWORD));

      // The owner, from their own IP, still signs in.
      await login(VICTIM_IP, victim.email, TEST_PASSWORD).expect(200);
      // The attacker's IP is not blocked for other accounts either: the key is IP + e-mail.
      await login(ATTACKER_IP, 'someone-else@test.local', 'guess').expect(401);
    });
  });

  describe('POST /auth/register: 3 per hour per IP', () => {
    let sequence = 0;
    const register = (ip: string) => {
      sequence += 1;
      return anonymous(t)
        .post('/api/v1/auth/register')
        .set('X-Forwarded-For', ip)
        .send({
          email: `throttled${sequence}@test.local`,
          displayName: `Throttled ${sequence}`,
          password: 'a long enough password',
        });
    };

    it('answers 429 to the fourth registration from one IP', async () => {
      for (let i = 0; i < 3; i++) {
        await register(ATTACKER_IP).expect(201);
      }

      expectTooManyRequests(await register(ATTACKER_IP));
      await register(VICTIM_IP).expect(201);
    });
  });

  describe('PATCH /auth/password: 5 per 15 minutes per IP', () => {
    it('answers 429 to the sixth attempt from one IP', async () => {
      const agent = loginAs(t, 'member').set('X-Forwarded-For', ATTACKER_IP);
      const attempt = () =>
        agent
          .patch('/api/v1/auth/password')
          .send({ currentPassword: 'wrong guess', newPassword: 'a brand new password' });

      for (let i = 0; i < 5; i++) {
        await attempt().expect(400);
      }

      expectTooManyRequests(await attempt());
    });
  });
});
