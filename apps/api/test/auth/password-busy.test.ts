// The password routes when the argon2 waiting line is full. The test occupies the app's own
// semaphore (2 slots, 16 waiting) with tasks it holds open, instead of generating real load.
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD_HASH_SLOTS } from '../../src/common/auth/password.service.js';
import type { Semaphore } from '../../src/common/semaphore.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser, TEST_PASSWORD } from '../helpers/factories.js';

const RUNNING = 2;
const WAITING = 16;

function expectBusy(response: Response): void {
  expect(response.status).toBe(503);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(response.headers['retry-after']).toBe('2');
  expect(response.body).toMatchObject({
    status: 503,
    title: 'Service Unavailable',
    detail: 'The server is busy. Try again in a moment.',
  });
}

describe('password hashing under saturation', () => {
  let t: TestApp;
  let slots: Semaphore;
  let release: () => void;
  let held: Promise<void>[];

  beforeAll(async () => {
    t = await createTestApp();
    slots = t.app.get<Semaphore>(PASSWORD_HASH_SLOTS);
    const gate = new Promise<void>((resolve) => (release = resolve));
    held = Array.from({ length: RUNNING + WAITING }, () => slots.run(() => gate));
  });

  afterAll(async () => {
    release();
    await Promise.all(held);
    await t.close();
  });

  it('holds every slot and fills the waiting line', () => {
    expect(slots.queued).toBe(WAITING);
  });

  it('answers a login with 503 and Retry-After instead of queueing it', async () => {
    const user = createUser(t.db);

    expectBusy(
      await anonymous(t)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: TEST_PASSWORD }),
    );
    expect(slots.queued).toBe(WAITING);
  });

  it('answers a registration with 503, and creates no account', async () => {
    const email = 'busy-register@test.local';

    expectBusy(
      await anonymous(t)
        .post('/api/v1/auth/register')
        .send({ email, displayName: 'Busy', password: 'a long enough password' }),
    );
    await anonymous(t)
      .post('/api/v1/auth/login')
      .send({ email, password: 'a long enough password' })
      .expect(503);
  });

  it('answers a password change with 503', async () => {
    expectBusy(
      await loginAs(t, 'member')
        .patch('/api/v1/auth/password')
        .send({ currentPassword: TEST_PASSWORD, newPassword: 'a brand new password' }),
    );
  });

  it('serves logins again once the line drains', async () => {
    release();
    await Promise.all(held);
    const user = createUser(t.db);

    await anonymous(t)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: TEST_PASSWORD })
      .expect(200);
  });
});
