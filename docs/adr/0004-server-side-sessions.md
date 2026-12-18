# 0004. Opaque server-side sessions instead of JWT

Status: Accepted

Date: 2026-12-18

## Context

The challenge brief asks for authentication and roles. The first design proposed a JWT access
token with a rotating refresh token. A JWT needs a signing secret. The reviewer's server accepts
no secrets baked into the image, and a secret generated at start dies with the container, which
would sign everyone out on every restart. Roles must also change immediately: an admin who
demotes or disables a user expects it to take effect on the next request, not when a token
expires. The app runs as a single instance next to its database.

## Decision

[session.service.ts](../../apps/api/src/common/auth/session.service.ts):

- On sign-in the server creates 32 random bytes (`randomBytes(32)`, base64url, 43 characters) and
  sends them in the `sid` cookie. The `sessions` table stores only their SHA-256, so a copy of
  the database holds no usable token.
- A session lasts 7 days from sign-in (fixed, not sliding). `last_seen_at` is rewritten at most
  every 5 minutes, so reads do not turn into writes.
- Every request looks the session up and joins the user, so the role and the disabled flag are
  read fresh each time ([session.guard.ts](../../apps/api/src/common/auth/session.guard.ts)).
- Revocation is a row delete: sign-out, a role change, disabling a user, a forced sign-out by an
  admin, and a password change (which keeps the caller's own session). Signing in also revokes
  the caller's previous session. Expired rows are deleted at every sign-in and by an hourly
  timer ([session-cleanup.service.ts](../../apps/api/src/modules/auth/session-cleanup.service.ts)).
- A user keeps at most 50 sessions: a new sign-in deletes the oldest beyond that. The demo
  accounts are shared by every visitor, so without the cap their sessions would pile up for a
  week.

Passwords ([password.service.ts](../../apps/api/src/common/auth/password.service.ts)):

- argon2id at the OWASP minimum: 19 MiB of memory, 2 iterations, 1 lane, via `@node-rs/argon2`
  (prebuilt binaries, no install script).
- At most two hashes or verifications run at once (a semaphore), and at most 16 more wait. Two
  times 19 MiB fits in the 512 MB container; a burst of logins would not. When 16 already wait,
  the request is refused at once with a 503 problem and `Retry-After: 2` rather than queued
  behind work whose clients may have given up.
- Signing in with an unknown e-mail verifies against a dummy hash computed at bootstrap, so it
  costs the same as a wrong password and does not reveal which addresses exist
  ([auth.service.ts](../../apps/api/src/modules/auth/auth.service.ts)). Unknown e-mail, wrong
  password and disabled account get the same 401 detail.
- Login is limited to 5 attempts a minute per IP and e-mail, and to 20 a minute per IP whatever
  the e-mail (an IPv6 client counts by its /64), so rotating the e-mail does not buy more argon2
  work. Registration is limited to 3 an hour per IP, password changes to 5 per 15 minutes
  ([throttle.ts](../../apps/api/src/common/security/throttle.ts)).

## Consequences

Good:

- No secret to manage, rotate or leak. Restarts keep everyone signed in (the sessions are in the
  `/data` volume).
- Role changes, disabling and forced sign-out take effect on the next request.
- The cookie is HttpOnly, so scripts on the page cannot read the token.

Costs:

- One database read per authenticated request. On one SQLite file this costs microseconds; on a
  remote database it would be a network round trip.
- Sessions live in one database, so they do not work across instances without a shared store.
- Every hash uses real CPU time on the one core. The semaphore makes a third concurrent sign-in
  wait for a slot, and a flood beyond the waiting line gets 503s, legitimate users included. A
  hash that is already waiting is not cancelled when its client disconnects.
- No "remember me", no refresh, and no listing of a user's own sessions.
- The rate limits are in memory and reset on restart.

## Alternatives considered

- JWT with refresh tokens: needs a secret, and revocation needs a deny-list in the database
  anyway, which removes the reason to use JWT.
- bcrypt: not memory-hard, and OWASP lists argon2id first.
