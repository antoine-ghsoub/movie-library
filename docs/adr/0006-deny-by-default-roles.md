# 0006. Three roles, deny-by-default guards and the authorisation matrix test

Status: Accepted

Date: 2026-12-18

## Context

The challenge brief asks for authentication with roles. The app has 38 operations: some open to
everyone, some for signed-in members, some for editors, some for admins. A forgotten check on one
route is the most likely security bug, and it is invisible in a code review of that route alone.

## Decision

Roles are ranked: `member` < `editor` < `admin` (`hasRole` in
[auth-user.ts](../../apps/api/src/common/auth/auth-user.ts)). A higher role can do everything a
lower one can.

| Role   | Can do                                                                           |
| ------ | -------------------------------------------------------------------------------- |
| Anyone | Browse, search, filter, read movies, people and visible reviews                  |
| member | Watchlist, ratings, own reviews, AI search, change own password                  |
| editor | Create, edit and soft-delete movies; hide, show and delete any review            |
| admin  | Restore movies; manage users and roles; audit log, stats, runtime, export, reset |

Every route states its rule with exactly one decorator
([access.decorators.ts](../../apps/api/src/common/auth/access.decorators.ts)): `@Public()` or
`@Roles(minimum)`. Both also write an `x-access` extension into the OpenAPI document, so the rule
is visible in `/docs` and in [openapi.json](../../packages/api-client/openapi.json).

Four global guards run in this order on every request ([app.module.ts](../../apps/api/src/app.module.ts)):

1. rate limit (`@nestjs/throttler`, in memory);
2. session: attaches the user, then answers 401 unless the route is `@Public()`; a route with no
   decorator therefore requires a session (deny by default);
3. CSRF on unsafe methods (see [ADR 0005](0005-plain-http-hosting.md));
4. roles: 403 when the user's role is below the route's minimum.

Rules that depend on the data, not only on the role, are pure functions with table tests:

- reviews ([reviews.policy.ts](../../apps/api/src/modules/reviews/reviews.policy.ts)): only the
  author edits a review; the author or an editor deletes it; hidden reviews are visible to their
  author and to editors. Lists and single reviews use the same rule.
- user changes ([user-update-policy.ts](../../apps/api/src/modules/users/user-update-policy.ts)):
  an admin cannot change their own role or disable themself, demo accounts cannot be changed,
  and the last active admin cannot be demoted or disabled. A role change or a disable also ends
  the user's sessions.

The [authorisation matrix](../../apps/api/test/authz/authz-matrix.test.ts) reads every operation
from the generated OpenAPI document and calls it as anonymous, member, editor and admin. It
expects 401, 403 or "anything else" from the rule. It also compares each operation's `x-access`
with `ACCESS_POLICY`, a table written by hand in the test. That table exists because the guard
metadata and `x-access` come from the same decorator: without it, changing an admin route to
`@Public()` would change both, and the matrix would still pass. A new route fails the test until
it is added to the table on purpose.

## Consequences

Good:

- Every route has a reviewed access level; the test calls every operation as each of the four
  kinds of caller and cannot skip a route.
- The front end hides links by role ([nav.ts](../../apps/web/src/app/nav.ts)) and guards routes
  (`RequireRole` in [router.tsx](../../apps/web/src/app/router.tsx)), but the API never relies
  on that.
- Role changes apply at once, because the role is read from the database on every request
  (see [ADR 0004](0004-server-side-sessions.md)).

Costs:

- The matrix calls routes with ids that do not exist and no body. It proves the guards, not the
  ownership rules inside handlers; those have their own integration tests.
- One fixed hierarchy: no per-movie permissions, no custom roles.
- Adding a route means touching the hand-written table as well. That is the point, but it is
  one more step.
