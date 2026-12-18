# Architecture

How the movie library is built, from the container down to the SQL. This page describes the
code as it is. The reasons behind each choice are in [DECISIONS.md](../DECISIONS.md) and the
[ADRs](adr/README.md). Running the container is covered in the [runbook](runbook.md), the HTTP
contract in the [API guide](api.md).

## Contents

- [Context and constraints](#context-and-constraints)
- [Components](#components)
- [Request flow](#request-flow)
- [API module map](#api-module-map)
- [Data model](#data-model)
- [Authentication and sessions](#authentication-and-sessions)
- [Search and pagination](#search-and-pagination)
- [AI search](#ai-search)
- [Front end](#front-end)
- [Build and delivery](#build-and-delivery)

## Context and constraints

The app is a movie library for a one-day code challenge. Anyone can browse, search and filter
500 films. Members keep a watchlist, rate and review. Editors manage the catalog and moderate
reviews. Admins manage users and see an audit log, statistics and runtime figures. One AI
helper turns a sentence into search filters.

It runs on the reviewer's server, which sets hard limits. Each limit shaped the design:

| Constraint                                       | What the code does about it                                                                                                                                                                                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One container, linux/amd64, non-root             | One Node process serves the API, the SPA, `/docs` and the probes ([ADR 0001](adr/0001-single-container.md)). The image is built for linux/amd64 only and runs as UID 10001.                                                                                                                   |
| 1 CPU, 512 MB RAM, no swap                       | V8 heap capped at 256 MB (`NODE_OPTIONS`). At most two argon2id hashes at once, 16 more waiting. SQLite page cache of 8 MB. The SPA is compressed at build time, never per request. CI fails above 400 MiB peak memory.                                                                       |
| About 2 GB of disk for image, data and logs      | Image budget 450 MB and a 2,000 MB total for image, data and logs, both checked in CI. WAL truncated to 16 MB. Audit log pruned to 5,000 rows. At most 50 sessions per user. Registration closes at 1,000 accounts. Request bodies capped at 100 kB. Docker log rotation of 3 files of 10 MB. |
| No host folders, no shell access for the authors | SQLite lives in the `/data` named volume. The operator starts the container with one command printed by `scripts/run-command.sh` ([ADR 0010](adr/0010-delivery-as-published-image.md)).                                                                                                       |
| Plain HTTP on port 4100, on a public address     | Session cookie without `Secure` by default, no HSTS, a strict CSP, a CSRF header check, no secure-context browser APIs, a visible "no real passwords" notice ([ADR 0005](adr/0005-plain-http-hosting.md)).                                                                                    |
| No outbound internet except one AI endpoint      | The catalog is seeded from a snapshot committed to the repository ([ADR 0009](adr/0009-seed-from-snapshot.md)). Fonts are bundled. Posters are loaded by the visitor's browser from Wikimedia, never by the server.                                                                           |
| AI endpoint: one call at a time, a few a minute  | A queue of one, global, per-user and per-address quotas, a cache, and a rule-based fallback for every failure ([ADR 0008](adr/0008-ai-search-helper.md)).                                                                                                                                     |

Measured in CI on ubuntu-24.04 under the production limits (1 CPU, 512 MB, read-only root,
non-root):

| Figure                           | Measured                                                                   | Budget in CI           |
| -------------------------------- | -------------------------------------------------------------------------- | ---------------------- |
| Image size, uncompressed         | 303 MB                                                                     | 450 MB                 |
| Cold start to the first `/ready` | 2.0 s, seeding 500 films included                                          |                        |
| Load test, 20 connections, 60 s  | 585 requests a second; p50 17.6 ms, p95 120 ms, p99 181 ms; no errors      | p95 300 ms, p99 500 ms |
| Peak memory                      | 91 MiB before the load test, 122 MiB after it                              | 400 MiB                |
| Disk: image, data and logs       | 316 MB (image 303, data 3, logs 10)                                        | 2,000 MB               |
| Persistence                      | Data survives a restart and a new container on the same volume; no re-seed |                        |

## Components

```mermaid
flowchart LR
  browser["Browser: React SPA"]
  wikimedia["Wikimedia image hosts"]
  ai["AI endpoint: POST /api/structured"]

  subgraph container["Container: one Node 22 process, UID 10001, port 4100"]
    express["Express 5 middleware: request ID, security headers, static site, request log, cookies, body parsers"]
    nest["NestJS: global guards, validation, controllers, services"]
    repos["Repositories: Drizzle and raw SQL"]
    spa["Built SPA in /app/public, precompressed"]
    db[("SQLite /data/app.db: WAL and FTS5")]
  end

  browser -->|"HTTP :4100"| express
  express -->|"GET outside /api, /docs, /health, /ready"| spa
  express --> nest
  nest --> repos
  repos --> db
  nest -->|"AI search only, when configured"| ai
  browser -->|"HTTPS, poster images only"| wikimedia
```

- **One process, one port.** `/api/v1/*` is the REST API, `/docs` is Swagger UI (with the raw
  document at `/docs/openapi.json` and `/docs/openapi.yaml`), `/health` and `/ready` are the
  probes, and every other `GET` serves the built SPA with a history fallback to `index.html`.
- **One database connection.** `DatabaseService` owns the only better-sqlite3 connection. It is
  synchronous, so a request handler runs its queries without interleaving with another request.
- **Optional AI.** The AI endpoint is called only for `POST /api/v1/search/interpret`, and only
  when `AI_API_URL` and `AI_API_KEY` are set.
- **Posters.** The API stores and returns poster URLs. The browser loads the images. A poster
  URL must be `https://` on `upload.wikimedia.org` or `thumb.wikimedia.org`, the hosts every
  seeded poster uses (`POSTER_HOSTS` in `common/domain.ts`), and the CSP's `img-src` is built
  from the same list. Otherwise the public editor account could plant an image on another host
  and log every visitor who opens the page.

## Request flow

```mermaid
flowchart TD
  req["Incoming request"] --> rid["requestIdMiddleware: X-Request-Id"]
  rid --> helmet["Security headers: CSP, frame and referrer policy"]
  helmet --> nostore["Under /api: Cache-Control no-store"]
  nostore --> static{"GET or HEAD, outside the API paths, and a file or an HTML page?"}
  static -->|yes| file["Send file, .br or .gz copy when accepted"]
  static -->|no| log["pino-http request logger"]
  log --> parse["cookie-parser, JSON and form body parsers, 100 kB limit"]
  parse --> route{"Nest route?"}
  route -->|no| nf["Problem+json 404 fallback"]
  route -->|yes| g1["AppThrottlerGuard: 429 with Retry-After"]
  g1 --> g2["SessionGuard: attach user, 401 unless public"]
  g2 --> g3["CsrfGuard: unsafe methods need X-Requested-With, 403"]
  g3 --> g4["RolesGuard: minimum role, 403"]
  g4 --> pipe["ValidationPipe: DTOs, unknown keys rejected, 400"]
  pipe --> ctrl["Controller"]
  ctrl --> svc["Service: rules, one synchronous transaction"]
  svc --> repo["Repository and AuditService in the same transaction"]
  repo --> res["JSON response"]
  g1 -.->|error| filter["ProblemDetailsFilter: application/problem+json"]
  g2 -.->|error| filter
  g3 -.->|error| filter
  g4 -.->|error| filter
  pipe -.->|error| filter
  svc -.->|error| filter
```

The order is fixed in two places. `configureApp()` in `apps/api/src/app.setup.ts` registers the
Express middleware, and `AppModule` registers the four global guards in the order shown. The
same `configureApp()` runs in production, in the OpenAPI generator and in every integration
test, so the tests exercise the production HTTP stack.

Details worth knowing:

- The request ID is taken from an incoming `X-Request-Id` when it matches
  `^[A-Za-z0-9._:-]{1,128}$`, otherwise it is a new UUID. It is echoed in the response header,
  written on every log line of the request and included in every error body.
- Every response under `/api` carries `Cache-Control: no-store`, errors included: API answers
  depend on the session and change with every write, so no browser or proxy may keep them. The
  header is set before routing, so a 401, 404 or 429 has it too.
- The static site never serves hidden files (`.env`, `.git/`), paths that escape the build
  folder, or anything under `/api`, `/docs`, `/health` and `/ready`. Hashed files under
  `/assets` are cached for a year, everything else is revalidated.
- The request logger skips the probes and `/docs`. It writes the method, the path without the
  query string, the status, the duration and, for a signed-in user, the user ID and role.
- Every error leaves through `ProblemDetailsFilter` as RFC 9457 problem details. Unknown errors
  become an opaque 500 whose full stack trace is logged with the request ID. A UNIQUE violation
  that a service did not map itself becomes a 409. A CHECK violation becomes a 400 with a
  generic detail, and the constraint's name is logged as a warning: it means a DTO let invalid
  input through.
- Node's HTTP server closes idle keep-alive sockets after 5 s, requires headers within 10 s and
  the whole request body within 30 s. There is no socket inactivity timeout, so an AI search can
  wait for the model.

## API module map

Everything lives in `apps/api/src`.

| Path                 | What it owns                                                                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.ts`            | Process entry. Validates the environment and exits on error (names only, never values), builds the app, arms a 10 s shutdown deadline, exits on any uncaught error, listens.                                                                        |
| `app.module.ts`      | Imports every module and registers the global guards: throttler, session, CSRF, roles.                                                                                                                                                              |
| `app.setup.ts`       | HTTP setup shared by production, the OpenAPI script and the tests: proxy trust, server timeouts, middleware order, `no-store` under `/api`, `api/v1` prefix (probes excluded), validation pipe, error filter, Swagger UI at `/docs`.                |
| `openapi.ts`         | Builds the app without opening a port and writes the OpenAPI document with sorted keys. The committed copy is `packages/api-client/openapi.json`.                                                                                                   |
| `config/`            | The zod schema of every environment variable, the typed `AppConfig` and its injection token.                                                                                                                                                        |
| `db/`                | Drizzle schema, connection pragmas, migrations run at open, `DatabaseService` (one connection, synchronous transactions), the `people_text` builder.                                                                                                |
| `common/auth/`       | Session service and cookie, argon2id password service with its bounded hashing queue, the session, CSRF and roles guards, `@Public()`, `@Roles()`, `@CurrentUser()`.                                                                                |
| `common/http/`       | Problem details (`ProblemException`, the mapper, the filter), request IDs, the validation pipe, `ParseIdPipe`, `@ApiProblems()`.                                                                                                                    |
| `common/pagination/` | The cursor codec and the shared page shape and query DTO.                                                                                                                                                                                           |
| `common/search/`     | `toFtsQuery()`, the FTS5 query sanitiser.                                                                                                                                                                                                           |
| `common/audit/`      | `AuditService.record()` (writes in the caller's transaction and prunes to 5,000 rows) and `diffFields()`.                                                                                                                                           |
| `common/` (other)    | Throttle presets and `AppThrottlerGuard`, domain constants (roles, genres, statuses, poster hosts), a semaphore with an optional bound on waiters, shared validation decorators.                                                                    |
| `platform/`          | Logging (pino, redaction, per-request lines), security headers, the static site, body parsers, server timeouts, the problem+json 404 fallback, process lifecycle.                                                                                   |
| `seed/`              | Snapshot loader and validator, `SeedService` (seed at start, demo accounts, admin password, demo reset), the synthetic ratings and reviews generator, demo account constants.                                                                       |
| `modules/health/`    | `GET /health` (liveness, no database) and `GET /ready` (database answers and seed applied).                                                                                                                                                         |
| `modules/meta/`      | `GET /meta`: public demo logins, whether AI and registration are on, poster mode, version. Built from configuration alone.                                                                                                                          |
| `modules/auth/`      | Register, login, logout, current user, password change, and the hourly expired-session cleanup.                                                                                                                                                     |
| `modules/users/`     | Admin user list, role change, disable and enable, forced sign-out, with a pure update policy (own account, demo accounts, last admin).                                                                                                              |
| `modules/movies/`    | Catalog list, search, detail, create, update, soft delete, restore. The list plan and SQL builder. `MovieReadService`, the read model other modules reuse.                                                                                          |
| `modules/people/`    | The people picker search (name contains the text, prefix matches first) and the person detail data.                                                                                                                                                 |
| `modules/genres/`    | The fixed list of 18 genres.                                                                                                                                                                                                                        |
| `modules/catalog/`   | `GET /catalog/facets`: genre and language counts, year and runtime ranges.                                                                                                                                                                          |
| `modules/watchlist/` | The signed-in user's watchlist, newest first, with idempotent add and remove.                                                                                                                                                                       |
| `modules/ratings/`   | Rate and unrate, with the movie's aggregates recomputed in the same transaction.                                                                                                                                                                    |
| `modules/reviews/`   | Reviews, the pure visibility and ownership policy, hide and show by moderators, the moderation queue, the review body normaliser. Saving an unchanged body is not an edit. A movie's review count uses the same visibility rule as its review list. |
| `modules/search/`    | `POST /search/interpret`: AI clients (HTTP and fake), prompt, output normaliser, rule-based interpreter, queue, per-user, per-address and global quotas, cache, metrics.                                                                            |
| `modules/audit/`     | `GET /admin/audit-log`, newest first, filterable by action, entity type and actor.                                                                                                                                                                  |
| `modules/admin/`     | Statistics, runtime figures (memory, cgroup memory, database and WAL size, event loop delay, AI counters), JSON export, demo reset.                                                                                                                 |

The layering rule: controllers handle HTTP, services hold the rules, repositories hold the SQL.
Only repositories, the DB module, the seeder and the test factories are meant to import Drizzle
or the schema. Two services in `common/` break the rule today: `SessionService` and
`AuditService` query through Drizzle themselves. That seam is what a later move to Postgres
would rewrite ([ADR 0002](adr/0002-sqlite-wal-fts5.md)).

## Data model

The schema is `apps/api/src/db/schema.ts`. Migrations are SQL files in `apps/api/migrations`:
`0000_init.sql` is generated by drizzle-kit, `0001_movies_fts.sql` (the FTS5 index) and
`0002_genres.sql` (the 18 genre rows) are written by hand
([ADR 0003](adr/0003-drizzle-checked-in-migrations.md)). They run when the database is opened.

```mermaid
erDiagram
  users ||--o{ sessions : "signs in with"
  users ||--o{ watchlist_items : "keeps"
  users ||--o{ ratings : "gives"
  users ||--o{ reviews : "writes"
  users |o--o{ audit_log : "acts in"
  movies ||--o{ watchlist_items : "is listed in"
  movies ||--o{ ratings : "receives"
  movies ||--o{ reviews : "receives"
  movies ||--o{ movie_credits : "credits"
  people ||--o{ movie_credits : "is credited in"
  movies ||--o{ movie_genres : "is tagged"
  genres ||--o{ movie_genres : "tags"
  movies ||--|| movies_fts : "indexed by"

  users {
    integer id PK
    text email UK
    text display_name
    text password_hash
    text role
    integer is_demo
    integer disabled_at
    integer created_at
    integer updated_at
  }
  sessions {
    integer id PK
    text token_hash UK
    integer user_id FK
    integer created_at
    integer expires_at
    integer last_seen_at
  }
  movies {
    integer id PK
    text title
    text original_title
    integer year
    integer runtime_minutes
    text overview
    text poster_url
    integer poster_width
    integer poster_height
    text poster_license
    text language
    text country
    text imdb_id
    text wikidata_id UK
    text wikipedia_url
    integer popularity
    real rating_avg
    integer rating_count
    text people_text
    integer created_at
    integer updated_at
    integer deleted_at
  }
  people {
    integer id PK
    text name
    text wikidata_id UK
  }
  movie_credits {
    integer movie_id PK, FK
    text role PK
    integer position PK
    integer person_id FK
  }
  genres {
    integer id PK
    text name UK
    text slug UK
  }
  movie_genres {
    integer movie_id PK, FK
    integer genre_id PK, FK
  }
  watchlist_items {
    integer user_id PK, FK
    integer movie_id PK, FK
    integer created_at
  }
  ratings {
    integer user_id PK, FK
    integer movie_id PK, FK
    integer score
    integer created_at
    integer updated_at
  }
  reviews {
    integer id PK
    integer movie_id FK
    integer user_id FK
    text body
    text status
    integer created_at
    integer updated_at
  }
  audit_log {
    integer id PK
    integer created_at
    integer actor_id FK
    text action
    text entity_type
    integer entity_id
    text diff
    text request_id
  }
  app_meta {
    text key PK
    text value
    integer updated_at
  }
  movies_fts {
    text title
    text original_title
    text overview
    text people_text
  }
```

Conventions: integer primary keys, `AUTOINCREMENT` on the tables the audit log points at (so a
deleted row's ID is never reused), timestamps as Unix milliseconds with defaults computed by
SQLite, `NOT NULL` unless a column is optional, and a `CHECK` for every fixed value set. Tables
are not declared `STRICT`, because drizzle-kit cannot express it and its table rebuilds would
drop it; the `CHECK` constraints cover the columns where it matters. Length checks count
Unicode code points, as SQLite's `length()` does, and the DTOs validate every such column in the
same unit (`CodePointLength`), so input that passes validation also passes the `CHECK`.

| Table             | Keys and constraints that matter                                                                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`           | `email` unique and `CHECK (email = lower(email))`, which makes uniqueness case-insensitive. Display name 1 to 50 characters. `role` in member, editor, admin. Index `(role, id)`.                                                                                              |
| `sessions`        | Stores only the SHA-256 of the cookie token (`token_hash`, unique). Cascades on user delete. Indexes on `user_id` and `expires_at`.                                                                                                                                            |
| `movies`          | `wikidata_id` unique (the seed key). Title 1 to 200 characters, year 1888 to 2100, runtime positive or null, `rating_avg` 0 to 10, `rating_count` and `popularity` not negative. One `(column, id)` index per sort: popularity, year, `title COLLATE NOCASE`, rating, created. |
| `people`          | `wikidata_id` unique (null for people added by editors). Index on `name COLLATE NOCASE` for the picker.                                                                                                                                                                        |
| `movie_credits`   | Primary key `(movie_id, role, position)`: billing order. Unique `(movie_id, role, person_id)`: a person once per role. `role` in director, cast. Index `(person_id, role)` for the person filter.                                                                              |
| `genres`          | 18 fixed rows with explicit IDs, from `0002_genres.sql`. A test checks they match the constants in `common/domain.ts`.                                                                                                                                                         |
| `movie_genres`    | Primary key `(movie_id, genre_id)`. Index `(genre_id, movie_id)` for the genre filter.                                                                                                                                                                                         |
| `watchlist_items` | Primary key `(user_id, movie_id)`. Index `(user_id, created_at, movie_id)`: the keyset order of "my watchlist".                                                                                                                                                                |
| `ratings`         | Primary key `(user_id, movie_id)`. `score` 1 to 10. Index on `movie_id` for the aggregate recomputation.                                                                                                                                                                       |
| `reviews`         | Unique `(user_id, movie_id)`: one review per user per movie. Body 1 to 4,000 characters, `status` visible or hidden. Indexes `(movie_id, created_at, id)` and `(status, created_at, id)`.                                                                                      |
| `audit_log`       | `actor_id` is set to null when the user is deleted. `diff` is JSON (`{ field: { from, to } }`). Indexes for actor, action and entity filters. Pruned to the newest 5,000 rows on every write.                                                                                  |
| `app_meta`        | Key-value state. `seed.version` records the snapshot that was applied (`<date>:<count>:<hash>`).                                                                                                                                                                               |
| `movies_fts`      | FTS5 external-content table over `movies`: `unicode61 remove_diacritics 2` tokenizer, prefix indexes of 2 and 3 characters.                                                                                                                                                    |

Three triggers keep `movies_fts` in step with `movies`: after insert, after delete, and after an
update of `title`, `original_title`, `overview` or `people_text` only. Rating and popularity
updates therefore never touch the index. Soft-deleted movies stay in the index on purpose, so a
restore needs no re-index; every search joins `movies` and filters `deleted_at IS NULL`.

Denormalised columns, each maintained in the same transaction as its source:

- `movies.people_text`: director and cast names, written by the movies repository with the
  credits, so full-text search covers people.
- `movies.rating_avg` and `rating_count`: recomputed with `COUNT` and `AVG` over the movie's
  ratings after every rating change, never adjusted incrementally. The full-precision mean is
  stored and used for sorting; API responses round it to one decimal, and the `minRating` filter
  compares that rounded value. A rating change, including the seeder's, never moves the movie's
  `updated_at`.

Connection pragmas (`db/connection.ts`): `journal_mode = WAL`, `synchronous = NORMAL`,
`foreign_keys = ON`, `busy_timeout = 5000`, `cache_size = -8000` (8 MB), `temp_store = MEMORY`,
`journal_size_limit = 16777216`. On shutdown the connection runs `PRAGMA optimize`, then
`wal_checkpoint(TRUNCATE)`, then closes.

## Authentication and sessions

Sign-in uses opaque server-side sessions, not JWTs
([ADR 0004](adr/0004-server-side-sessions.md)). Roles and guards are described in
[ADR 0006](adr/0006-deny-by-default-roles.md).

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant G as Global guards
  participant A as AuthService
  participant P as PasswordService
  participant D as SQLite

  B->>G: POST /api/v1/auth/login with X-Requested-With
  Note over G: Throttler: 5 a minute per IP and e-mail, 20 a minute per IP. Session: route is public. CSRF: header present, Origin matches Host. Roles: none required.
  G->>A: login(email, password)
  A->>D: find user by e-mail
  A->>P: argon2id verify, real hash or a dummy hash
  Note over P: At most 2 hashes run and 16 wait. Beyond that: 503 with Retry-After 2
  A->>D: revoke the caller's previous session, delete expired sessions, insert SHA-256 of a new token, keep the user's newest 50
  A-->>B: 200 with the user, Set-Cookie sid, HttpOnly, SameSite=Strict, 7 days

  B->>G: GET /api/v1/me/watchlist with the cookie
  G->>D: session joined to user, by token hash, not expired
  Note over G,D: A disabled user counts as anonymous. last_seen_at is rewritten at most every 5 minutes.
  Note over G: Roles: member or higher, otherwise 403
  G-->>B: 200 page of movies
```

How it works:

- **Token.** 32 random bytes, base64url (43 characters). The cookie holds the token; the
  database holds only its SHA-256, so a copy of the database contains no usable session. A
  cookie that does not match the token format is ignored without a query.
- **Cookie.** `sid` with `HttpOnly`, `SameSite=Strict`, `Path=/`, max age 7 days. With
  `COOKIE_SECURE=true` it gains `Secure` and is renamed `__Host-sid`.
- **Passwords.** argon2id with 19 MiB memory, 2 iterations, 1 lane (the OWASP minimum),
  behind a semaphore of 2 with at most 16 waiting. When the line is full, a sign-in,
  registration or password change is refused at once with a 503 problem and `Retry-After: 2`,
  instead of queueing behind work whose clients may have given up. A hash already waiting is not
  cancelled when its client disconnects. An unknown e-mail is verified against a dummy hash
  computed at start, so it costs the same time as a wrong password. Unknown e-mail, wrong
  password and disabled account give the same 401.
- **Guards.** `SessionGuard` resolves the cookie on every route and rejects anonymous callers
  unless the route is `@Public()`: deny by default. `CsrfGuard` requires
  `X-Requested-With: XMLHttpRequest` on every unsafe method, public routes included (login
  CSRF), and rejects an `Origin` header that does not name the request's host. The API sends no
  CORS headers. `RolesGuard` applies `@Roles(minimum)` with member < editor < admin.
- **Every route declares its access.** `@Public()` and `@Roles()` also write the `x-access`
  extension into the OpenAPI document. The authorisation matrix test calls every operation as
  anonymous, member, editor and admin, and compares the result with an access table written
  independently in the test.
- **Rate limits.** In memory, per process: 120 requests a minute per IP and route by default;
  for sign-in, 5 a minute per IP and e-mail plus 20 a minute per IP whatever the e-mail (an
  IPv6 client counts by its /64), so rotating the e-mail does not buy more argon2 work;
  3 registrations an hour per IP; 5 password changes per 15 minutes per IP; 10 AI searches a
  minute per IP. Every 429 carries `Retry-After` (`AppThrottlerGuard`). The probes are never
  limited.

When sessions end:

| Event                                       | Effect                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| Sign-out (`POST /auth/logout`)              | That session is deleted and the cookie cleared.                          |
| Sign-in or registration on the same browser | The browser's previous session is deleted first.                         |
| A sign-in beyond 50 sessions for one user   | The user's oldest sessions beyond the newest 50 are deleted.             |
| Password change                             | Every other session of the user is deleted; the current one stays.       |
| Admin changes a user's role or disables it  | Every session of that user is deleted, in the same transaction.          |
| Admin forces a sign-out                     | Every session of that user is deleted, and the action is audited.        |
| `ADMIN_PASSWORD` changed between starts     | The admin account gets the new hash and all its sessions are deleted.    |
| Admin resets the demo data                  | Every session except the caller's is deleted.                            |
| 7 days after sign-in                        | The session no longer resolves.                                          |
| Cleanup                                     | Expired rows are deleted at start, every hour, and on every new sign-in. |

Sessions are not extended on use: `last_seen_at` is recorded, but `expires_at` stays at
sign-in plus 7 days.

## Search and pagination

`GET /api/v1/movies` serves browsing, search and filtering through one code path
([ADR 0007](adr/0007-keyset-pagination.md)).

```mermaid
flowchart LR
  q["Validated query DTO"] --> plan["planMovieList: sanitise q, pick the sort, decode the cursor"]
  plan --> sql["buildPageQuery and buildCountQuery: SQL text with ? parameters"]
  sql --> repo["MoviesRepository: run both on the one connection"]
  repo --> page["buildPage: limit + 1 rows to items and nextCursor"]
  page --> dto["MovieReadService: genres, directors, watchlist flag, rounded rating"]
```

### Text search

User text never reaches `MATCH` as typed. `toFtsQuery()` in `common/search/fts-query.ts`:

1. normalises to NFKC and keeps the first 200 characters;
2. keeps only runs of letters, digits and combining marks, the characters the `unicode61`
   tokenizer keeps, so every FTS5 operator character disappears;
3. keeps at most 8 tokens and wraps each in double quotes, so `OR` or `NEAR` match literally;
4. adds `*` to the last token, so the word being typed matches as a prefix.

`Blade runn` becomes `"Blade" "runn"*`. Text with nothing searchable left (`***`) is treated as
no search at all. The tokenizer removes diacritics, so `amelie` finds Amélie.

With a search text the page query starts with a materialised CTE, so each bm25 score is computed
once:

```sql
WITH matches AS MATERIALIZED (
  SELECT rowid AS movie_id, bm25(movies_fts, 10.0, 5.0, 1.0, 3.0) AS score
  FROM movies_fts WHERE movies_fts MATCH ?
)
SELECT m.id, m.title, ..., matches.score AS sortValue
FROM movies m JOIN matches ON matches.movie_id = m.id
WHERE m.deleted_at IS NULL AND <filters> AND <keyset condition>
ORDER BY matches.score ASC, m.id ASC
LIMIT ?
```

The weights are per column: title 10, original title 5, overview 1, people 3. A film called
Alien ranks above a film whose summary mentions an alien. bm25 scores are negative and lower is
better, so relevance sorts ascending.

### Filters

All filters are ANDed and every query excludes soft-deleted movies.

| Filter                     | SQL                                                                                                                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `genre` (repeatable)       | The movie has all the genres: `movie_genres` grouped by movie with `HAVING COUNT(*) = <number asked>`.                                                                                                |
| `yearFrom`, `yearTo`       | `m.year >= ?`, `m.year <= ?`.                                                                                                                                                                         |
| `runtimeMin`, `runtimeMax` | Range on `runtime_minutes`. A movie with an unknown runtime is excluded by either bound.                                                                                                              |
| `minRating`                | Rated, and the one-decimal average the responses show is at least this (`CAST(m.rating_avg * 10 + 0.5 AS INTEGER) / 10.0 >= ?`), so a film shown as 7.0 passes `minRating=7`. `0` sets no constraint. |
| `language`                 | `m.language = ? COLLATE NOCASE`.                                                                                                                                                                      |
| `person`                   | The person is credited as director or cast (`movie_credits` subquery).                                                                                                                                |

### Sorts and keyset pagination

| Sort                | Order                       | Column and index                                  |
| ------------------- | --------------------------- | ------------------------------------------------- |
| `popular` (default) | Most Wikipedia sitelinks    | `popularity`, `movies_popularity_idx`, descending |
| `relevance`         | Best match first, needs `q` | `matches.score`, computed per query, no index     |
| `title`             | A to Z                      | `title COLLATE NOCASE`, `movies_title_idx`        |
| `year`, `-year`     | Oldest or newest first      | `year`, `movies_year_idx`                         |
| `-rating`           | Best rated first            | `rating_avg`, `movies_rating_idx`                 |
| `-created`          | Most recently added first   | `created_at`, `movies_created_idx`                |

With `q` the default sort is `relevance`, without it `popular`. `relevance` without `q` is a 400.

The page is "the rows after the cursor in this order". The cursor is the sort value and ID of the
last row of the previous page. The condition is one row-value comparison, and the ID breaks ties
in the same direction as the sort column:

```sql
-- ascending sorts
(m.year, m.id) > (?, ?)        ORDER BY m.year ASC, m.id ASC
-- descending sorts
(m.popularity, m.id) < (?, ?)  ORDER BY m.popularity DESC, m.id DESC
```

Because every column sort has a `(column, id)` index in the same order, SQLite reads the first
`limit + 1` index entries after the cursor and stops, with no sort step. Two details keep it that
way:

- **Title collation on the bound value.** The title index stores `title COLLATE NOCASE`. The
  comparison is written `(m.title, m.id) > (? COLLATE NOCASE, ?)`: the collation on the bound
  value makes the comparison use the collation of the title index. `NOCASE` folds ASCII letters
  only, which is what the index stores. `test/movies/query-plan.test.ts` runs `EXPLAIN QUERY PLAN` for every column sort and
  fails if the plan stops using the index in order or stops seeking to the cursor.
- **Relevance re-anchors on the cursor row.** bm25 depends on statistics of the whole index, so
  adding or editing any movie shifts every score, and a stored score may no longer fall between
  the same two rows. The relevance condition therefore looks the cursor's movie up in the current
  matches and starts after its current score. The stored score is only a fallback when that movie
  no longer matches:

  ```sql
  (matches.score, m.id) > (COALESCE((SELECT score FROM matches WHERE movie_id = ?), ?), ?)
  ```

The query asks for `limit + 1` rows. The extra row is not returned; it only proves that a next
page exists, so the last page has `nextCursor: null` instead of a cursor to an empty page. The
count query has the same `FROM` and `WHERE` without the keyset condition. Both run back to back
on the single synchronous connection, so `total` always matches the page.

### Cursor format and validation

A cursor is `base64url(JSON { "s": sort, "v": value, "id": id })`. It is opaque to clients and
not signed: editing one only moves around in public data. `decodeCursor()` rejects with a 400
problem (`errors[0].path` is `cursor`) any cursor that:

- is empty, longer than 1,200 characters, or not base64url;
- is not a JSON object with exactly the keys `s`, `v` and `id`;
- has an `id` that is not a positive safe integer, or a `v` that is not a string, a finite number or null;
- was issued for another sort than the one requested (the client changed the sort but kept the
  cursor).

The movie list and the watchlist also check the value's type: a string for `title`, a number for
every other sort. Without that, SQLite would compare text with numbers by its own rules and
return nonsense. Each list stamps its own sort key into its cursors (`-added` for the watchlist,
`newest` for the admin user list), so a cursor from one list is refused by another.

Page sizes: 24 by default, 1 to 60 accepted. Every cursor-paginated list (movies, watchlist,
reviews, moderation queue, users, audit log) answers `{ items, nextCursor, total }`.

## AI search

`POST /api/v1/search/interpret` turns a sentence into the same filters `GET /movies` accepts.
It returns filters only; the SPA then calls `GET /movies` with them, so model output reaches SQL
only through the validated query a human would send ([ADR 0008](adr/0008-ai-search-helper.md)).
It is for signed-in members and above.

### Modes

| Mode       | When                                                   | Client                                                                                                        |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `live`     | `AI_API_URL` and `AI_API_KEY` set                      | `HttpAiClient` calls `POST {AI_API_URL}/api/structured`.                                                      |
| `fake`     | Not set, `NODE_ENV` is not `production`                | `FakeAiClient` answers with the rule-based interpreter in the endpoint's envelope, after 400 ms (0 in tests). |
| `disabled` | Not set, `NODE_ENV=production` (the container default) | No client. Every answer is the rule-based interpretation with notice `ai_disabled`.                           |

`GET /ready` reports the mode in its `ai` field. `GET /meta` reports `aiEnabled`, false only in
`disabled` mode. The fake client runs the whole path (queue, quotas, cache, output check), and
tokens such as `#timeout`, `#busy` or `#invalid` in the query make it fail on purpose.

### Flow

```mermaid
flowchart TD
  ask["POST /search/interpret, member or higher, 10 a minute per IP"] --> mode{"AI client configured?"}
  mode -->|no| disabled["Fallback: ai_disabled"]
  mode -->|yes| cache{"Same query in the cache?"}
  cache -->|yes| cached["Cached AI answer"]
  cache -->|no| inflight{"Same query already in flight?"}
  inflight -->|yes| join["Share that call's result"]
  inflight -->|no| user{"User, or the caller's address across accounts, over 3 a minute or 20 a day?"}
  user -->|yes| limited["429 with Retry-After"]
  user -->|no| busy{"Global quota of 6 a minute or 250 a day spent, or paused after an upstream 429?"}
  busy -->|yes| fbusy["Fallback: ai_busy, Retry-After"]
  busy -->|no| queue{"Queue: 1 running, at most 3 waiting, 10 s wait"}
  queue -->|"full or waited too long"| fbusy
  queue -->|turn comes| call["AI client call. Live: model haiku, timeoutMs 60000, our abort at 70 s"]
  call --> ok{"200 with a usable answer?"}
  ok -->|yes| norm["normaliseAiOutput: zod per field, clamp, map names to a person"]
  norm --> answer["200, source ai, cached for 24 h"]
  ok -->|no| fail["Fallback with the notice for the failure"]
```

Every fallback is a 200 with `source: "fallback"`, a `notice`, and the rule-based
interpretation of the sentence, so the user still gets results. Apart from the sign-in check, request
validation and the per-IP rate limit, the only error a caller can get is the 429 of their own
quota. Every `ai_busy` answer carries `Retry-After`: the time until the global quota or the
upstream pause allows a call, or the queue's 10 s wait bound.

| Notice           | When                                                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_disabled`    | No AI endpoint is configured in production.                                                                                                                             |
| `ai_busy`        | The global quota is spent, the endpoint answered 429 (calls pause for its `Retry-After`, or 60 s), three queries are already waiting, or a query waited more than 10 s. |
| `ai_timeout`     | Our 70 s abort fired, the endpoint answered 504, or a shutdown aborted the call in progress.                                                                            |
| `ai_unavailable` | The endpoint could not be reached, answered 400, 401, 403, 502 or anything unexpected, or the query was still waiting when the app began shutting down.                 |
| `ai_invalid`     | The 200 body was not JSON with a non-null `structured` member, or nothing in it survived the output check.                                                              |

Quota rules:

- Two caller quotas apply, both 3 a minute and 20 a day: one per account and one per client
  address across all its accounts, so registering more accounts from one place buys nothing. The
  address is the client IP, an IPv6 client by its /64 and an IPv4-mapped address as plain IPv4
  (`limits/address-key.ts`). A demo account's quota is kept per account and address, because
  its password is public and one visitor must not use it up for everyone else.
- The caller quotas count only calls that produced an AI answer; a failed call is refunded on
  both.
- The global quota counts every call made, because the endpoint counts it too. It sits below
  the key's own limits of 10 a minute and 300 a day.
- What the quotas do not stop: visitors from many addresses can still spend the global budget
  for everyone, and clients behind one NAT share one address budget.
- The cache keeps 200 successful answers for 24 h, keyed by the query after NFKC normalisation,
  trimming, lower-casing and whitespace collapsing. Fallbacks are not cached. The demo reset
  clears it, because the reset gives every person a new id and a cached `person` filter would
  point at nothing.
- All of this is in memory. A restart resets the quotas and the cache.

Untrusted input and output:

- The sentence (1 to 300 characters) is made one line, has `<`, `>` and `&` escaped, and is
  wrapped in `<query>` tags. The system prompt says the text inside is data, not instructions.
- The JSON Schema is flat, every property required, with an enum for genres and sorts.
- `normaliseAiOutput()` checks each field on its own with zod: a wrong type becomes "not set".
  Unknown genres are dropped (at most 4 kept), years and runtimes are clamped to the bounds
  `GET /movies` accepts and ordered, the rating is clamped to 1 to 10, a language is kept only
  if the catalog has it, keywords are cut to 200 characters, keywords with nothing searchable in
  them are dropped, and `relevance` is dropped without keywords. The first name that matches
  exactly one person becomes the `person` filter; other names join the keywords.
- The rule-based interpreter keeps its years and runtimes inside the same bounds, so a fallback
  never produces a filter that `GET /movies` would refuse.
- `HttpAiClient` keeps the key in a private field, never reads an error body, and logs only the
  outcome kind, status and duration. A rejected key is logged once per process.
- On shutdown the queue aborts the running call and turns waiting queries away.

## Front end

The SPA is in `apps/web/src`: React 19, React Router 7 in data mode, TanStack Query 5, Tailwind 4
with Radix-based components copied into `components/ui`, react-hook-form with zod for forms, and
Recharts for the admin charts. Shared code sits in `app/`, `api/`, `components/` and `lib/`;
each page and its components live in a folder under `features/`.

### Start-up

`main.tsx` creates the query client and the router, then renders
`AppProviders` (query cache, a listener that turns the app anonymous on any 401, and the toast
outlet, loaded lazily) around `RouterProvider`.

The root route's loader puts `GET /auth/me` and `GET /meta` in the cache before anything
renders, so the session and the server settings are known when guards decide. They are not
revalidated on navigation; sign-in, sign-out and 401s update the cache directly. `RootLayout`
draws the shell (skip link, header, `main` landmark), restores scroll on Back and Forward, and
sets the poster mode from `GET /meta`.

### Routes

Every page is a lazily loaded chunk. Access rules sit in the router as layout routes; the API
enforces the same rules.

| Path                                           | Guard                                     | Page                                    |
| ---------------------------------------------- | ----------------------------------------- | --------------------------------------- |
| `/`                                            | none                                      | Catalog: browse, search, filter, sort   |
| `/movies/:id`                                  | none                                      | Movie detail                            |
| `/about`                                       | none                                      | About and data credits, running version |
| `/watchlist`                                   | `RequireRole minRole="member"`            | The user's watchlist                    |
| `/account`                                     | `RequireRole minRole="member"`            | Who you are signed in as, password      |
| `/movies/new`, `/movies/:id/edit`              | `RequireRole minRole="editor"`            | Movie form                              |
| `/moderation`                                  | `RequireRole minRole="editor"`            | Review moderation                       |
| `/admin` (redirects to `/admin/users`)         | `RequireRole minRole="admin"`             | Admin layout                            |
| `/admin/users`, `/admin/audit`, `/admin/stats` | (inside `/admin`)                         | Users, audit log, statistics            |
| `/login`                                       | `RequireGuest`                            | Sign-in                                 |
| `/register`                                    | `RequireGuest`, `RequireRegistrationOpen` | Sign-up                                 |
| `*`                                            | none                                      | Not found                               |

- `RequireRole` sends anonymous visitors to `/login?next=<page>` and shows a 403 page in place
  to signed-in users without the role.
- `RequireGuest` sends a signed-in user on to `next` (only when it is a path on this site) or
  to the catalog.
- `RequireRegistrationOpen` shows a "sign-up closed" page when `GET /meta` says registration is
  off.
- The header links come from `app/nav.ts`, each with a minimum role: the main sections in the
  header bar, Account and About in the user menu, all of them in the mobile menu. Hiding a link
  is a convenience only.

### Pages

- **Catalog** (`features/catalog`). A search box, filters (genres, years, runtime, minimum
  rating, language) in a sidebar on wide screens and a sheet on narrow ones, removable chips
  with "Clear all", and a sort menu, all kept in the URL. The grid's columns follow the width it
  gets (container queries), from 2 on a phone to 7. The end of the grid is a real "Load more
  films" button, which an `IntersectionObserver` presses early for those who scroll, so
  keyboard and screen-reader users have the same path. Signed-in users get an "Ask AI" tab when
  `GET /meta` says AI is on.
- **Movie detail** (`features/movie-detail`, `features/engagement`). Facts and credits, the
  caller's own score as a 1 to 10 radio group saved on each choice, a watchlist toggle
  (`aria-pressed`) that updates at once and rolls back if the server refuses, and the reviews:
  newest first, a form for members who have not reviewed the film, Edit and Delete for the
  author, Delete for moderators, Hide and Show for editors and admins. Anonymous visitors get
  sign-in links that bring them back.
- **Editor tools** (`features/movie-editor`). On the detail page, Edit and a confirmed Delete.
  An editor goes back to the catalog with a toast saying an admin can restore the film; an admin
  stays on the page, which shows the film as deleted with a Restore button, and the toast offers
  Undo. The film form (`/movies/new`, `/movies/:id/edit`) has a people picker (a combobox over
  `GET /people?q=` that can add a new name) and asks before leaving with unsaved changes.
- **Watchlist** and **Moderation**. `/watchlist` is a poster grid, most recently added first.
  `/moderation` lists every review, newest first, to hide, show or delete.
- **Sign-in, sign-up, account.** `/login` takes an e-mail and password or one click on a demo
  account listed by `GET /meta`. `/register` creates a member account and signs it in. Both
  show `HttpNotice`. `/account` shows who is signed in and a password change; demo accounts see
  why they cannot change theirs instead of a form the server would refuse.
- **Admin** (`features/admin`). Section links, not ARIA tabs, because each section is a route.
  `/admin/users` lists every account with search and role filters in the URL, and changes roles
  (confirmed), disables, enables and ends sessions. `/admin/audit` lists audited changes with
  filters for action, entity type and actor. `/admin/stats` has catalog and community charts,
  each with a caption and a data table behind "Show the numbers", the server's runtime figures
  polled every 15 s while the tab is visible, the JSON export, and the demo reset, which needs
  `RESET` typed to confirm.

### Talking to the API

- `api/client.ts` is an `openapi-fetch` client typed by `@movielib/api-client`, which is
  generated from the API's own OpenAPI document. A drift check in CI fails when the two differ.
- A middleware adds `X-Requested-With: XMLHttpRequest` to `POST`, `PUT`, `PATCH` and `DELETE`.
- Another middleware reports every 401, except from the login call, to the session-expiry
  listener, which clears the session so guards send the user to sign in.
- `unwrap()` turns every non-2xx answer into an `ApiError` built from the problem details.
- Query defaults (`lib/query-client.ts`): data is fresh for 60 s, 4xx answers are never
  retried, other failures are retried twice, mutations are never retried. Keys start with their
  resource (`movies`, `catalog`, `me`, `meta`), so one prefix invalidates a family.
- The convention written down in `api/queries.ts`: lists use `useInfiniteQuery`, with
  `nextCursor` as the next page parameter.

### Catalog state in the URL

`features/catalog/filters.ts` keeps search, filters and sort in the URL, with the API's
parameter names and limits. Parsing never throws: a malformed or out-of-range value is dropped,
because anyone can type a URL. Whatever survives parsing is valid for the API. The query sent
to the API leaves out unset values and the default sort, because the API answers 400 to unknown
or meaningless parameters. `AskAiPanel` hands the AI's result back as these same filters, and
the catalog writes them to the URL, so a shared link never calls the AI again. The panel runs
one request at a time, shows how long it has taken, can cancel it, counts down a rate-limit
wait, and announces every status change in a polite live region. A note above the grid says how
the AI read the sentence, or why the rule-based fallback ran instead.

### Posters, theme, motion and accessibility

- `PosterImage` reserves a 2:3 box (no layout shift), fades the image in, and falls back to
  `GeneratedPoster` when the URL is missing or the image fails. The generated poster takes its
  colours and pattern from a hash of the title. With `POSTERS=generated` the API sends no poster
  URLs and every poster is generated, so no image is requested from Wikimedia.
- The theme follows the system until the user picks light or dark, saved in `localStorage`.
  `public/theme-init.js` applies it before the first paint. It is an external file, not an
  inline script, so the CSP can stay `script-src 'self'`.
- `lib/motion.ts` has one switch for route view transitions and turns them off under
  `prefers-reduced-motion: reduce`. Components gate their animations with `motion-safe:` or
  the utilities in `styles/global.css`, and a `reduce` rule there is a safety net for anything
  that slips through.
- After a client-side navigation, `RouteAnnouncer` moves focus to the new page's heading and
  announces the page name in a polite live region.
- `HttpNotice` is a permanent warning that cannot be dismissed, on the sign-in and
  registration pages: the server has no HTTPS, so passwords travel in clear text.
- Nothing uses secure-context-only browser APIs (`crypto.randomUUID`, the clipboard API,
  service workers), because the deployed origin is plain HTTP.
- Fonts (Fraunces and Instrument Sans) are bundled from `@fontsource-variable` packages and
  preloaded by a small Vite plugin.

In development, Vite serves the SPA on port 5173 and proxies `/api`, `/docs`, `/health` and
`/ready` to the API on port 4100, so the browser sees one origin as in production.

## Build and delivery

CI is one workflow, `.github/workflows/ci.yml`. It builds and tests on every pull request and
push to `main`, publishes an image on pushes to `main` and on `v*` tags, and creates a GitHub
Release for `v*` tags. It stops at a published, attested image: the operator runs it
([ADR 0010](adr/0010-delivery-as-published-image.md)).

```mermaid
flowchart LR
  trigger["Pull request, push to main, v* tag"] --> static
  trigger --> testapi
  trigger --> testweb
  trigger --> container
  static["static: lint, format check, shellcheck, action pins, compose admin check, release notes dry run, typecheck, build, OpenAPI drift check, seed tool tests"]
  testapi["test-api: Vitest, real SQLite files"]
  testweb["test-web: Vitest, Testing Library, MSW"]
  container["container: build linux/amd64, run under production limits, container checks, smoke test, load test, memory and disk after load, persistence across a restart and a new container"]
  static --> publish
  testapi --> publish
  testweb --> publish
  container --> publish
  publish["publish, pushes only: push to GHCR with SBOM and provenance, attest, pull anonymously, run the checks again"]
  publish --> release["release, v* tags only: GitHub Release with the run command and the rollback digest"]
```

What each job proves:

- **static**: ESLint, Prettier, shellcheck on the shell scripts, a check that every third-party
  action is pinned to a commit SHA, a check that `compose.yaml` publishes only the local demo
  admin password, a dry run of the release notes (rendered and checked), TypeScript, both
  production builds, and `pnpm check:api`, which regenerates the OpenAPI document and client
  types and fails if they differ from the committed ones.
- **test-api** and **test-web**: the unit and integration suites. API integration tests boot the
  real app on a temporary SQLite file.
- **container**: lints the Dockerfile, builds the image for linux/amd64, starts it with
  `compose.yaml` (which mirrors the production limits) on a fresh volume, then:
  1. `scripts/container-checks.sh`: cold start, Docker health, platform, image size under
     450 MB, UID 10001, read-only root, writable `/data` and `/tmp`, CPU, memory, swap, pids and
     capability limits, log rotation, no restarts or OOM kill, peak memory under 400 MiB;
  2. `scripts/smoke.sh`: the SPA, `/health` (with the expected commit), `/ready`, `/docs`, the
     security headers, the catalog, search, filters, a refused invalid query, the demo sign-ins,
     role refusals, a film the demo editor creates and deletes again, and an admin sign-in
     (CI passes the local compose admin password);
  3. `scripts/load.mjs`: autocannon with 20 connections for 60 s, a read-heavy mix with about
     one request in ten signed in, failing above p95 300 ms or p99 500 ms. To act as 1,024
     clients that are each rate limited on their own, it sends `X-Forwarded-For`, which the app
     believes only because CI layers `.github/ci/compose.load.yaml` (`TRUST_PROXY=true`) on
     `compose.yaml`; the production command never sets it;
  4. the container checks again for memory, restarts and disk (image, data volume and logs
     under 2,000 MB), now that the load test has grown the logs;
  5. `scripts/persistence.mjs` writes a film and a rating, then checks them after a restart and
     again in a new container on the same volume, and checks that the seed did not run twice;
     the smoke test runs once more against the new container.

  The measured figures (the table under [Context and constraints](#context-and-constraints)) go
  into the job summary.

- **publish**: only after the four jobs above pass, on pushes. Tags are `sha-<short commit>` and
  `edge` on `main`, and `<version>`, `<major>.<minor>` and `latest` on release tags. The push
  carries an SBOM and BuildKit provenance, and a signed SLSA build provenance attestation is
  added. The job then logs out, pulls the digest with no credentials, and runs the container
  checks and smoke test against the published image.
- **release**: renders `.github/scripts/release-notes.sh` with the run command for the new digest
  and the previous release's digest for rollback.

A second workflow, `.github/workflows/verify-deploy.yml`, is run by hand after a deployment. It
runs the smoke test from a GitHub runner against the deployed server, over the public internet,
and can require `/health` to report an expected commit. The server's address is not in the
repository: it comes from the workflow's `base_url` input or the repository variable
`DEPLOY_URL`. The smoke test signs in with the public demo accounts and leaves no data behind;
its admin sign-in runs only when the repository has an `ADMIN_PASSWORD` secret.

The browser end-to-end suite ([e2e/README.md](../e2e/README.md)) is not part of CI. `pnpm e2e`
runs Playwright and Chromium against the real built app on its own port, with a fresh database
and a stand-in for the AI endpoint. The browser reaches the app under a name that is not
`localhost`, so the page is not a secure context, as on the real server.

### Image

The `Dockerfile` has five stages:

```mermaid
flowchart LR
  node["node: node 22.24.0 bookworm-slim, pinned by digest"] --> base["base: pnpm 10 through corepack"]
  base --> deps["deps: pnpm fetch from the lockfile only"]
  deps --> build["build: offline install, build web and API, precompress the SPA, pnpm deploy --prod, assemble /out/app, prune"]
  node --> runtime["runtime: user 10001, /data volume, copy /out/app, self-test, healthcheck, entrypoint"]
  build -->|"/out/app"| runtime
```

- **deps** copies only `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml`, so the
  download layer is rebuilt only when dependencies change.
- **build** installs with `--offline`, which proves the deps layer is complete. It writes
  Brotli and gzip copies of the SPA's text files, deploys the API with production dependencies
  only, and copies exactly `package.json`, `node_modules`, `dist`, `public` (the SPA),
  `migrations`, `seed` and `healthcheck.mjs`. It removes the SQLite C sources, the prebuilt
  binaries for other platforms and the TypeScript compiler that a Swagger peer dependency pulls
  in.
- **runtime** starts again from the `node` stage (no pnpm), removes npm, npx, corepack and yarn, creates
  user and group 10001, creates `/data` with mode 0700 owned by that user, sets
  `NODE_ENV=production`, `PORT=4100`, `DATA_DIR=/data`, `WEB_DIST=/app/public` and
  `NODE_OPTIONS=--max-old-space-size=256`, and copies the app owned by root. As user 10001 it runs
  `scripts/image-selftest.mjs`, which loads both native modules (an SQLite FTS5 query, an argon2
  hash and verify) and fails the build if a binary is missing or wrong. The `HEALTHCHECK` runs
  `node healthcheck.mjs` against `/ready`. The entrypoint is `node dist/main.js` in exec form, so
  Node receives `SIGTERM` from `docker stop`. Build metadata (`APP_VERSION`, `GIT_SHA`,
  `BUILD_TIME`) and OCI labels come last to keep the layers above cacheable.

At start the app opens the database, runs pending migrations, seeds if needed, then listens. On
`SIGTERM` it stops accepting connections, lets requests in flight finish, checkpoints and closes
the database, and exits; if that takes more than 10 s it exits anyway.
