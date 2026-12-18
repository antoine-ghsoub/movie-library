import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../../src/common/auth/csrf.guard.js';
import { SESSION_TTL_MS, SessionService } from '../../src/common/auth/session.service.js';
import { users } from '../../src/db/schema.js';
import { MAX_USERS } from '../../src/modules/auth/auth.service.js';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser } from '../helpers/factories.js';
import { setCookieOf } from './set-cookie.js';

const REGISTER = '/api/v1/auth/register';
const ME = '/api/v1/auth/me';

let sequence = 0;
function newAccount(overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return {
    email: `register${sequence}@example.test`,
    displayName: `New User ${sequence}`,
    password: 'a long enough password',
    ...overrides,
  };
}

describe('POST /auth/register', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const findUser = (email: string) => t.db.select().from(users).where(eq(users.email, email)).get();

  it('creates a member account, signs it in and returns the user', async () => {
    const agent = anonymous(t);

    const response = await agent
      .post(REGISTER)
      .send(newAccount({ email: 'ada@example.test', displayName: 'Ada' }))
      .expect(201);

    const stored = findUser('ada@example.test');
    expect(response.body).toEqual({
      user: {
        id: stored?.id,
        email: 'ada@example.test',
        displayName: 'Ada',
        role: 'member',
        isDemo: false,
      },
    });
    expect(stored).toMatchObject({ role: 'member', isDemo: false, disabledAt: null });
    // The agent kept the cookie: it is signed in.
    await agent.get(ME).expect(200, { user: response.body.user });
  });

  it('stores an argon2id hash, never the password', async () => {
    await anonymous(t)
      .post(REGISTER)
      .send(newAccount({ email: 'hash@example.test', password: 'my secret password' }))
      .expect(201);

    const hash = findUser('hash@example.test')?.passwordHash;
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain('my secret password');
  });

  it('sets an HttpOnly, SameSite=Strict session cookie named sid, without Secure by default', async () => {
    const response = await anonymous(t).post(REGISTER).send(newAccount()).expect(201);

    const cookie = setCookieOf(response);
    expect(cookie.name).toBe('sid');
    expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie.attributes).toMatchObject({
      httponly: true,
      samesite: 'Strict',
      path: '/',
      'max-age': String(SESSION_TTL_MS / 1000),
    });
    expect(cookie.attributes).not.toHaveProperty('secure');
    expect(cookie.attributes).not.toHaveProperty('domain');
  });

  it('normalises the e-mail address and trims the display name', async () => {
    const response = await anonymous(t)
      .post(REGISTER)
      .send(newAccount({ email: '  Grace.Hopper@Example.TEST ', displayName: '  Grace  ' }))
      .expect(201);

    expect(response.body.user).toMatchObject({
      email: 'grace.hopper@example.test',
      displayName: 'Grace',
    });
  });

  it('answers 409 with an error on email when the address is taken, in any case', async () => {
    createUser(t.db, { email: 'taken@example.test' });

    const response = await anonymous(t)
      .post(REGISTER)
      .send(newAccount({ email: 'TAKEN@example.test' }))
      .expect(409);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({
      status: 409,
      detail: 'An account with this e-mail address already exists.',
      errors: [{ path: 'email', message: 'email is already registered' }],
    });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('refuses an address in the domain reserved for the demo accounts, in any case', async () => {
    const response = await anonymous(t)
      .post(REGISTER)
      .send(newAccount({ email: 'Admin@Demo.Local' }))
      .expect(400);

    expect(response.body).toMatchObject({
      status: 400,
      detail: 'This e-mail address is reserved for the demo accounts.',
      errors: [{ path: 'email', message: 'email uses a reserved domain' }],
    });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    ['an invalid e-mail address', { email: 'not-an-email' }, 'email'],
    ['a password shorter than 10 characters', { password: 'short' }, 'password'],
    ['a password longer than 128 characters', { password: 'x'.repeat(129) }, 'password'],
    ['an empty display name', { displayName: '   ' }, 'displayName'],
    ['a display name over 50 characters', { displayName: 'x'.repeat(51) }, 'displayName'],
    // A caller cannot choose their role or the demo flag.
    ['a role', { role: 'admin' }, 'role'],
    ['the demo flag', { isDemo: true }, 'isDemo'],
  ])('rejects %s with 400 and creates nothing', async (_name, overrides, path) => {
    const account = newAccount(overrides);

    const response = await anonymous(t).post(REGISTER).send(account).expect(400);

    expect(response.body.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ path })]),
    );
    expect(findUser(String(account.email).trim().toLowerCase())).toBeUndefined();
  });

  it('revokes the session the caller already had', async () => {
    const sessions = t.app.get(SessionService);
    const oldToken = sessions.create(createUser(t.db).id);

    await request(t.http)
      .post(REGISTER)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `sid=${oldToken}`)
      .send(newAccount())
      .expect(201);

    expect(sessions.resolve(oldToken)).toBeNull();
  });

  it('requires the CSRF header', async () => {
    await request(t.http).post(REGISTER).send(newAccount()).expect(403);
  });
});

describe('POST /auth/register with REGISTRATION_ENABLED=false', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { REGISTRATION_ENABLED: 'false' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('answers 403 and creates nothing', async () => {
    const response = await anonymous(t)
      .post(REGISTER)
      .send(newAccount({ email: 'closed@example.test' }))
      .expect(403);

    expect(response.body).toMatchObject({
      status: 403,
      detail: 'Registration is closed on this server.',
    });
    expect(t.db.select().from(users).all()).toEqual([]);
  });
});

describe(`POST /auth/register with ${MAX_USERS} accounts`, () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    // One short of the cap, in one statement (the factory would take a second for 999 rows).
    t.db
      .insert(users)
      .values(
        Array.from({ length: MAX_USERS - 1 }, (_, i) => ({
          email: `filler${i}@example.test`,
          displayName: `Filler ${i}`,
          passwordHash: 'not-a-real-hash',
        })),
      )
      .run();
  });

  afterAll(async () => {
    await t.close();
  });

  it('accepts the last place, then answers 403', async () => {
    await anonymous(t).post(REGISTER).send(newAccount()).expect(201);

    const response = await anonymous(t)
      .post(REGISTER)
      .send(newAccount({ email: 'one-too-many@example.test' }))
      .expect(403);

    expect(response.body.detail).toBe(
      'This server has reached its account limit, so registration is closed.',
    );
    expect(t.db.select().from(users).all()).toHaveLength(MAX_USERS);
  });
});
