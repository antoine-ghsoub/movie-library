# API guide

A short guide to the REST API: how to sign in, how errors and lists look, and who may call what.
The live reference is Swagger UI at `/docs` on any running instance. It is generated from the
controllers and DTOs, so it cannot drift from the code.

## Where things are

| Path                 | What                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `/api/v1/...`        | The API. Every route below is under this prefix                                                 |
| `/health`, `/ready`  | Liveness and readiness probes, at the root (see the [runbook](runbook.md#health-and-readiness)) |
| `/docs`              | Swagger UI                                                                                      |
| `/docs/openapi.json` | The OpenAPI document, JSON                                                                      |
| `/docs/openapi.yaml` | The same document, YAML                                                                         |

The same document is committed as `packages/api-client/openapi.json`, with TypeScript types
generated from it in `packages/api-client/src/schema.d.ts`. The web app calls the API only
through those types. `pnpm check:api` regenerates both and fails if they differ from the
committed files, so a contract change is always visible in a diff.

Requests and responses are JSON. Request bodies are limited to 100 kB. Every response under
`/api`, errors included, carries `Cache-Control: no-store`: answers depend on the session, so no
browser or proxy may keep them.

Text limits count characters as Unicode code points, the unit SQLite's `length()` and the
schema's CHECK constraints use. An emoji with a variation selector, such as a red heart, counts
as two.

The examples use `http://localhost:4100`, the address of a local `docker compose up`. Replace
it with `http://<server>:4100` for another instance.

## Signing in

Sessions are server-side. `POST /api/v1/auth/login` (or `/auth/register`) sets an `HttpOnly`,
`SameSite=Strict` cookie named `sid` that holds a random token; the database stores only its
SHA-256. A session lasts 7 days. There is no bearer token and no JWT.

```sh
curl -s -c member.jar -X POST http://localhost:4100/api/v1/auth/login \
  -H 'X-Requested-With: XMLHttpRequest' -H 'Content-Type: application/json' \
  -d '{"email":"member@demo.local","password":"demo-member-2026"}'
```

```json
{
  "user": {
    "id": 1,
    "email": "member@demo.local",
    "displayName": "Demo Member",
    "role": "member",
    "isDemo": true
  }
}
```

The response carries
`Set-Cookie: sid=...; Max-Age=604800; Path=/; HttpOnly; SameSite=Strict`. Send the cookie back
with every request (`-b member.jar`). When the server runs behind HTTPS with `COOKIE_SECURE=true`
the cookie is `Secure` and named `__Host-sid` instead.

- `GET /api/v1/auth/me` answers 200 for everyone: `{ "user": null }` when signed out.
- A wrong e-mail address, a wrong password and a disabled account all get the same 401.
- `POST /api/v1/auth/logout` ends the session and clears the cookie (204).
- An account keeps at most 50 sessions. A new sign-in ends the oldest ones beyond that; this
  matters for the demo accounts, which every visitor shares.
- `POST /api/v1/auth/register` answers 409 when the address already has an account, so it tells
  a caller that an address is registered. That is an accepted trade-off: the app sends no e-mail,
  so it cannot give every sign-up the same "check your inbox" answer. The limit of 3 sign-ups an
  hour per IP bounds the probing.
- Password hashing is deliberately slow (argon2id). Two hashes run at once and at most 16 more
  wait. When that line is full, register, login and password change answer 503 with
  `Retry-After: 2` instead of queueing.
- A role change, disabling an account and an admin's "sign out everywhere" end the user's
  sessions at once. A password change ends every other session of the user.
- The public demo member and editor credentials are listed by `GET /api/v1/meta` and in the
  [README](../README.md).

## CSRF header

Every `POST`, `PUT`, `PATCH` and `DELETE` must send `X-Requested-With: XMLHttpRequest`, public
routes such as login included. When the browser sends an `Origin` header, it must name the host
the request was sent to. The API sends no CORS headers, so a page on another site can neither
set the header nor read a response. Without the header:

```json
{
  "type": "about:blank",
  "title": "Forbidden",
  "status": 403,
  "detail": "Missing X-Requested-With: XMLHttpRequest header.",
  "instance": "/api/v1/auth/login",
  "requestId": "5c596424-4f96-4ec5-a18c-2e6429487769"
}
```

## Errors

Every error is `application/problem+json` (RFC 9457), from one global filter. This one came from
`GET /api/v1/movies?yearFrom=1800&foo=1`:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "The request is invalid.",
  "instance": "/api/v1/movies",
  "requestId": "91004a36-9596-48e9-af84-9fae71573be4",
  "errors": [
    { "path": "foo", "message": "property foo should not exist" },
    { "path": "yearFrom", "message": "yearFrom must not be less than 1888" }
  ]
}
```

| Field       | Meaning                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------- |
| `type`      | `about:blank`: the status says what kind of error it is                                   |
| `title`     | The HTTP status text                                                                      |
| `status`    | The HTTP status                                                                           |
| `detail`    | A sentence for a person; absent when there is nothing to add to the title                 |
| `instance`  | The request path, without the query string                                                |
| `requestId` | Also the `X-Request-Id` response header and the `reqId` of the server's log line          |
| `errors`    | Validation only: one entry per failed rule, with a dotted path such as `directors.1.name` |

What to expect:

- Unknown query or body keys are a 400, not silently ignored. Values are never converted
  implicitly: `"false"` is not `true`.
- A duplicate (an e-mail already registered, a second review of the same movie) is a 409.
- 401 means not signed in; 403 means signed in without the right, or a missing CSRF header.
- 429 comes with a `Retry-After` header in seconds.
- 503 with `Retry-After` means the server is busy hashing passwords (see
  [Signing in](#signing-in)). Try again after the given seconds.
- A value that passes validation but breaks a database CHECK constraint is a 400 with the detail
  "The request does not satisfy a data constraint.", not a 500. It should not happen: the
  server logs it as a validation gap to fix.
- An unexpected error is a 500 with a fixed `detail` and the `requestId`. Its details go to the
  server log only.
- An unknown path outside the API (`/missing.png`) is a problem+json 404 too, never an HTML page.

## Pagination

Lists are keyset-paginated. Each page is `{ items, nextCursor, total }`:

- `total` counts every match across all pages;
- `nextCursor` is an opaque string, `null` on the last page;
- pass it back unchanged as `cursor`, with the same filters and sort, for the next page;
- `limit` defaults to 24, at most 60; a cursor is at most 1,200 characters.

`GET /api/v1/movies?genre=science-fiction&yearFrom=1990&yearTo=1999&limit=2` returned:

```json
{
  "items": [
    { "id": 65, "title": "The Matrix", "year": 1999, "...": "..." },
    { "id": 144, "title": "Jurassic Park", "year": 1993, "...": "..." }
  ],
  "nextCursor": "eyJzIjoicG9wdWxhciIsInYiOjk5LCJpZCI6MTQ0fQ",
  "total": 9
}
```

The next page:

```sh
curl -s 'http://localhost:4100/api/v1/movies?genre=science-fiction&yearFrom=1990&yearTo=1999&limit=2&cursor=eyJzIjoicG9wdWxhciIsInYiOjk5LCJpZCI6MTQ0fQ'
```

It started with Terminator 2: Judgment Day. The cursor is base64url JSON,
`{"s":"popular","v":99,"id":144}`: the sort it belongs to, the sort value of the last row and that
row's id. The next page is "the rows after (99, 144) in this order", so inserts and deletes during
a walk never make it repeat or skip a row. Do not build cursors by hand; they are validated, and a
cursor used with another sort is a 400:

```json
{
  "status": 400,
  "detail": "The cursor is not valid for this list. Load the list again from the first page.",
  "errors": [
    { "path": "cursor", "message": "cursor was issued for sort \"popular\", not \"title\"" }
  ]
}
```

(Fields `type`, `title`, `instance` and `requestId` left out.)

Lists that take `cursor` and `limit`: `GET /movies`, `/movies/{id}/reviews`, `/me/watchlist`,
`/moderation/reviews`, `/admin/users` and `/admin/audit-log`.

## Browsing and searching movies

`GET /api/v1/movies` takes these filters, all optional and combined with AND:

| Parameter                  | Meaning                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `q`                        | Full-text search over title, original title, overview, directors and cast. Up to 200 characters                                    |
| `genre`                    | A genre slug; repeat it (`genre=drama&genre=war`) for movies that have all of them                                                 |
| `yearFrom`, `yearTo`       | Release years, inclusive, 1888 to 2100                                                                                             |
| `runtimeMin`, `runtimeMax` | Minutes, 1 to 1000. Movies with an unknown runtime are excluded when either is set                                                 |
| `minRating`                | 0 to 10, compared with the one-decimal `ratingAvg` the responses show. Above 0, unrated movies are left out; 0 means no constraint |
| `language`                 | Original language, one of the values from `GET /catalog/facets`; ASCII letters match in any case                                   |
| `person`                   | A person id: movies they directed or acted in                                                                                      |
| `sort`                     | See below                                                                                                                          |

Search text is cleaned before it reaches SQLite: only letters, digits and combining marks are
kept, each word is quoted, and the last word matches as a prefix. Matching ignores case and
accents: `q=amelie` finds Amélie. Text with nothing searchable in it (`***`) means no text filter.

| `sort`      | Order                                                             |
| ----------- | ----------------------------------------------------------------- |
| `popular`   | Most popular first (Wikipedia sitelinks). The default without `q` |
| `relevance` | Best text match first. The default with `q`; a 400 without `q`    |
| `title`     | A to Z                                                            |
| `year`      | Oldest first                                                      |
| `-year`     | Newest first                                                      |
| `-rating`   | Best rated first                                                  |
| `-created`  | Most recently added first                                         |

`GET /api/v1/catalog/facets` gives the filter options (genres and languages with counts, year and
runtime ranges). `GET /api/v1/people?q=` finds people by name for the movie form's picker.

## Adding and editing movies

`POST /api/v1/movies` and `PATCH /api/v1/movies/{id}` (editor) take the fields shown in Swagger UI.
One rule is easy to miss: `posterUrl` must be an `https` URL on `upload.wikimedia.org` or
`thumb.wikimedia.org`, the hosts every seeded poster comes from, with no user name, password or
port. Anything else is a 400. Browsers load posters straight from that host, so another one,
entered through the public editor account, could track every visitor. The Content-Security-Policy
allows images from exactly these two hosts.

## AI search

`POST /api/v1/search/interpret` (signed in) turns a sentence into the filters above. It does not
return movies: the client applies the filters through `GET /movies`, so model output reaches the
database only through the same validated query as a person's choice.

```sh
curl -s -b member.jar -X POST http://localhost:4100/api/v1/search/interpret \
  -H 'X-Requested-With: XMLHttpRequest' -H 'Content-Type: application/json' \
  -d '{"query":"90s sci-fi under two hours"}'
```

On a server without the AI endpoint configured it answered:

```json
{
  "filters": { "genre": ["science-fiction"], "yearFrom": 1990, "yearTo": 1999, "runtimeMax": 120 },
  "explanation": "Science Fiction films from 1990 to 1999 under 120 minutes",
  "source": "fallback",
  "notice": "ai_disabled"
}
```

- `query` is 1 to 300 characters.
- `source` is `ai` when the model answered, `fallback` when a rule-based interpreter did.
- `notice` says why the fallback was used: `ai_disabled`, `ai_unavailable`, `ai_timeout`,
  `ai_busy` or `ai_invalid`; `null` with `source: ai`. Every AI failure is still a 200.
- With `ai_busy` the response also carries `Retry-After`.
- The only error specific to this route is 429 with `Retry-After`, when the caller is over their
  own quota: 3 questions a minute and 20 a day per account, and the same again per client
  address across all its accounts (an IPv6 client counts by its /64). A demo account's quota is
  kept per address, because every visitor shares the account. Only answers that came from the
  model count against these quotas.
- The same question (ignoring case and spacing) is answered from a cache for 24 hours. A demo
  reset clears the cache.

How the helper protects the AI endpoint (one call at a time, global quotas, timeouts) is in
[architecture.md](architecture.md) and [ADR 0008](adr/0008-ai-search-helper.md).

## Rate limits

In memory, per process, keyed by client IP and route, so they reset on restart. Behind a reverse
proxy, set `TRUST_PROXY=true`, or every client shares the proxy's IP. A limited request gets a 429
problem with `Retry-After`.

| Scope                    | Limit                                                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every route (default)    | 120 requests a minute per IP                                                                                                                                     |
| `POST /auth/login`       | 5 a minute per IP and e-mail address, and 20 a minute per IP whatever the e-mail (an IPv6 client by its /64)                                                     |
| `POST /auth/register`    | 3 an hour per IP; registration also closes at 1,000 accounts                                                                                                     |
| `PATCH /auth/password`   | 5 per 15 minutes per IP                                                                                                                                          |
| `POST /search/interpret` | 10 a minute per IP; then 3 a minute and 20 a day per account and per client address; then 6 calls a minute and 250 a day to the AI endpoint for the whole server |
| `/health`, `/ready`      | Not limited                                                                                                                                                      |

## Who may call what

Every route declares its minimum access level with exactly one decorator, `@Public()` or
`@Roles('member' | 'editor' | 'admin')`. Roles are ordered: member < editor < admin, and a higher
role may do everything a lower one may. A route without a decorator still requires a signed-in
user (the session guard denies by default), and the OpenAPI test fails for it.

The decorator also writes an `x-access` extension on the operation. The table below was
generated from that extension in `packages/api-client/openapi.json`. The authorisation matrix
test (`apps/api/test/authz/authz-matrix.test.ts`) calls every operation in the document as
anonymous, member, editor and admin, and compares the outcome with a policy table written
independently of the decorators, so loosening a route fails the test.

| Method | Path                                | Access | Success | Purpose                                                                   |
| ------ | ----------------------------------- | ------ | ------- | ------------------------------------------------------------------------- |
| GET    | `/health`                           | public | 200     | Liveness probe                                                            |
| GET    | `/ready`                            | public | 200     | Readiness probe (503 while starting)                                      |
| GET    | `/api/v1/meta`                      | public | 200     | Server facts for the SPA: demo logins, AI, registration, posters          |
| POST   | `/api/v1/auth/register`             | public | 201     | Create a member account and sign in                                       |
| POST   | `/api/v1/auth/login`                | public | 200     | Sign in with e-mail and password                                          |
| POST   | `/api/v1/auth/logout`               | public | 204     | Sign out                                                                  |
| GET    | `/api/v1/auth/me`                   | public | 200     | The signed-in user                                                        |
| PATCH  | `/api/v1/auth/password`             | member | 204     | Change my password                                                        |
| GET    | `/api/v1/movies`                    | public | 200     | Browse, search and filter the catalog                                     |
| POST   | `/api/v1/movies`                    | editor | 201     | Add a movie                                                               |
| GET    | `/api/v1/movies/{id}`               | public | 200     | A movie with its cast, credits and the caller's rating                    |
| PATCH  | `/api/v1/movies/{id}`               | editor | 200     | Edit a movie                                                              |
| DELETE | `/api/v1/movies/{id}`               | editor | 204     | Delete a movie (soft delete; an admin can restore it)                     |
| POST   | `/api/v1/movies/{id}/restore`       | admin  | 200     | Restore a deleted movie                                                   |
| PUT    | `/api/v1/movies/{id}/rating`        | member | 200     | Rate a movie, or change my rating (idempotent)                            |
| DELETE | `/api/v1/movies/{id}/rating`        | member | 200     | Remove my rating (idempotent)                                             |
| GET    | `/api/v1/movies/{id}/reviews`       | public | 200     | Reviews of a movie, newest first                                          |
| POST   | `/api/v1/movies/{id}/reviews`       | member | 201     | Review a movie                                                            |
| PATCH  | `/api/v1/reviews/{id}`              | member | 200     | Edit my review                                                            |
| DELETE | `/api/v1/reviews/{id}`              | member | 204     | Delete a review                                                           |
| PATCH  | `/api/v1/reviews/{id}/moderation`   | editor | 200     | Hide or show a review (audited)                                           |
| GET    | `/api/v1/moderation/reviews`        | editor | 200     | Moderation queue: all reviews, newest first                               |
| GET    | `/api/v1/catalog/facets`            | public | 200     | Filter options: genres and languages with counts, year and runtime ranges |
| GET    | `/api/v1/genres`                    | public | 200     | All genres, by name                                                       |
| GET    | `/api/v1/people`                    | public | 200     | Find people by name prefix (people picker)                                |
| GET    | `/api/v1/people/{id}`               | public | 200     | A person with the movies they directed and acted in                       |
| GET    | `/api/v1/me/watchlist`              | member | 200     | My watchlist, most recently added first                                   |
| PUT    | `/api/v1/me/watchlist/{movieId}`    | member | 204     | Add a movie to my watchlist (idempotent)                                  |
| DELETE | `/api/v1/me/watchlist/{movieId}`    | member | 204     | Remove a movie from my watchlist (idempotent)                             |
| POST   | `/api/v1/search/interpret`          | member | 200     | Turn a sentence into catalog filters (AI, with a plain-search fallback)   |
| GET    | `/api/v1/admin/users`               | admin  | 200     | List users, newest first                                                  |
| PATCH  | `/api/v1/admin/users/{id}`          | admin  | 200     | Change a user's role or disable the account (audited)                     |
| DELETE | `/api/v1/admin/users/{id}/sessions` | admin  | 204     | Sign a user out everywhere (audited)                                      |
| GET    | `/api/v1/admin/audit-log`           | admin  | 200     | Audit log, newest first (the latest 5,000 entries are kept)               |
| GET    | `/api/v1/admin/stats`               | admin  | 200     | Catalog and activity statistics for the dashboard charts                  |
| GET    | `/api/v1/admin/runtime`             | admin  | 200     | Process memory, container memory, database size and AI counters           |
| GET    | `/api/v1/admin/export`              | admin  | 200     | Download all data as JSON (no password hashes, no sessions)               |
| POST   | `/api/v1/admin/reset-demo`          | admin  | 204     | Reset demo data (audited)                                                 |

38 operations: 14 public, 10 member, 5 editor, 9 admin. The Purpose column is each operation's
summary; the two probes have none and are described by hand.

Rules the access level alone does not express, checked in the services:

- `PATCH /reviews/{id}`: only the author may edit a review, whatever their role. A moderator may
  hide it or delete it, never rewrite it.
- Saving a review with unchanged text changes nothing: the review is not marked as edited.
- `DELETE /reviews/{id}`: the author, or any editor or admin.
- Hidden reviews are visible to their author and to editors and admins only.
- A deleted movie is a 404 for everyone except admins, who see it with `deletedAt` set.
- `PATCH /admin/users/{id}` refuses (403) to change the caller's own account, a demo account, or
  the last active admin.
- `PATCH /auth/password` refuses (403) for demo accounts, whose passwords are shared.

More: [architecture.md](architecture.md) for the request flow,
[ADR 0004](adr/0004-server-side-sessions.md) for sessions,
[ADR 0006](adr/0006-deny-by-default-roles.md) for the role model and
[ADR 0007](adr/0007-keyset-pagination.md) for pagination.
