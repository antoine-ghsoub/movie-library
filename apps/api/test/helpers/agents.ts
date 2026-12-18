// supertest agents for integration tests. Both send the CSRF header on every request, like the
// SPA does; test the CSRF guard itself with plain `request(t.http)`.
import request from 'supertest';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../../src/common/auth/csrf.guard.js';
import { SessionCookie } from '../../src/common/auth/session-cookie.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import type { Role } from '../../src/common/domain.js';
import type { UserRow } from '../../src/db/schema.js';
import type { TestApp } from './create-test-app.js';
import { createUser } from './factories.js';

export type Agent = ReturnType<typeof request.agent>;

/**
 * An agent signed in as `who`: a role (a new user with that role is created) or an existing user.
 * The session is inserted directly through SessionService, so no password hashing or login route
 * is involved. The agent also keeps any cookie the server sets.
 */
export function loginAs(t: TestApp, who: Role | UserRow): Agent {
  const user = typeof who === 'string' ? createUser(t.db, { role: who }) : who;
  const token = t.app.get(SessionService).create(user.id);
  const cookieName = t.app.get(SessionCookie).name;
  return request
    .agent(t.http)
    .set('Cookie', `${cookieName}=${token}`)
    .set(CSRF_HEADER, CSRF_HEADER_VALUE);
}

/** An agent without a session. */
export function anonymous(t: TestApp): Agent {
  return request.agent(t.http).set(CSRF_HEADER, CSRF_HEADER_VALUE);
}
