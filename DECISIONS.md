# Architecture & trade-offs

## Focus

I chose **backend and infrastructure** as the focus. The reviewer's server set hard limits: one
container, 1 CPU, 512 MB of memory, about 2 GB of disk, plain HTTP on a public port, no SSH for me,
and no outbound internet except one rate-limited AI endpoint. Meeting those limits, and proving in
CI that the image meets them, is real engineering work, so it got the time. The front end is meant
to be clean, accessible and tested rather than large.

Each entry below has the same four parts: the decision, why, what it costs, and what I would do
with more time. The longer reasoning for the main ones is in the [ADRs](docs/adr/README.md), and
the mechanics are in [docs/architecture.md](docs/architecture.md).

## One container for the API and the SPA

- **Decision.** One Node process serves the REST API (`/api/v1`), the built React app, Swagger UI
  (`/docs`) and the probes (`/health`, `/ready`) on port 4100, with SQLite in the `/data` volume.
- **Why.** The server runs exactly one container. One origin also means no CORS and a cookie that
  can be `SameSite=Strict`. The SPA's files are precompressed (Brotli and gzip) at build time, so
  the one CPU never compresses on a request.
- **Cost.** The API and the front end scale, deploy and fail together. Static files share the
  event loop with the API.
- **More time.** A reverse proxy or CDN for static files and TLS, and the API as its own service.

## NestJS on Express 5

- **Decision.** NestJS 12 with its default Express adapter, ES modules, class-validator DTOs and
  `@nestjs/swagger` without its compiler plugin (every DTO property is declared explicitly).
- **Why.** Modules, guards, pipes and filters give clear places for access rules, validation and
  error mapping. The OpenAPI document comes from the same decorators the code runs on. Express is
  the default and the best documented adapter; on one core its throughput is not the limit.
- **Cost.** Decorator metadata and dependency injection are indirect, and ES modules with
  `emitDecoratorMetadata` are fragile: a circular DTO import broke metadata once and had to be
  split. A test now pins decorator metadata.
- **More time.** Nothing structural.

## SQLite with WAL and FTS5, not Postgres

- **Decision.** One SQLite file through better-sqlite3, with WAL, `synchronous=NORMAL`, foreign
  keys on, a 5 s busy timeout and the WAL truncated back to 16 MB after checkpoints. Full-text
  search is an FTS5 external-content table kept in step by three triggers.
- **Why.** The server allows one container and no second service. SQLite needs no process, no
  password and no network, starts in milliseconds and backs up as one file. FTS5 gives ranked,
  accent-insensitive search without another service. At a few MB of data and a handful of users it
  is more than fast enough.
- **Cost.** One writer at a time and one instance only. Queries are synchronous, so a slow query
  blocks the event loop. FTS5 and `bm25()` are SQLite-specific SQL.
- **The seam.** Drizzle access is meant to live in repository classes, so that a move to Postgres
  means rewriting the repositories, the schema and the migrations, not the services. The seam is
  not perfect: `SessionService` and `AuditService` in `common/` also query through Drizzle. The
  full-text search would become `tsvector` with a GIN index or a search service.
- **More time.** Postgres for any deployment with more than one instance, and the two common
  services moved behind repositories.

## Drizzle and checked-in SQL migrations

- **Decision.** The schema is `apps/api/src/db/schema.ts`. `drizzle-kit` generates SQL migrations
  from it, which are committed and applied at every start. The FTS5 index and the fixed genre list
  are hand-written migrations.
- **Why.** Drizzle stays close to SQL, needs no engine binary and lets raw SQL (FTS5, keyset
  comparisons) sit next to typed queries. Committed SQL can be read in review. The ORM I would
  otherwise have looked at had only a release candidate of its newest version.
- **Cost.** drizzle-kit cannot express `STRICT` tables, so CHECK constraints guard every fixed
  value set instead. It also wrote table-qualified CHECKs, which break SQLite table rebuilds; they
  are written with bare column names. There are no down-migrations, and "additive only" is a rule,
  not something a test enforces.
- **More time.** A CI check that a migration only adds, and a test that applies each migration to
  a copy of the previous release's database.

## Server-side sessions instead of JWT

- **Decision.** Sign-in sets a cookie holding 32 random bytes. The database stores only their
  SHA-256, with a 7-day expiry. Every request looks the session up and joins the user.
- **Why.** A JWT needs a signing secret, and no secret may be baked into the image; one generated
  at start would die with the container. A session needs no secret, and revoking it is a row
  delete: role changes, disabling, password changes and forced sign-outs take effect on the next
  request. The lookup costs one indexed query on a single instance.
- **Cost.** One database read per signed-in request, and a write at most every 5 minutes to keep
  `last_seen_at`. Sessions do not work across instances without a shared store.
- **More time.** Session listing for users ("sign out my other devices").

## argon2id with a concurrency cap

- **Decision.** argon2id at the OWASP minimum (19 MiB, 2 iterations, 1 lane), through
  `@node-rs/argon2`, with a semaphore that allows two hashes at once. Signing in with an unknown
  e-mail verifies against a dummy hash, so it takes as long as a wrong password.
- **Why.** Each hash needs 19 MiB. Two at a time fit in 512 MB; an unbounded burst of sign-ins
  would not. The library ships prebuilt binaries, so the image needs no compiler.
- **Cost.** Under a burst, sign-ins queue behind each other. The parameters are the minimum, not
  more.
- **More time.** Tune the cost on the real hardware and rehash on sign-in when parameters change.

## CSRF on a plain-HTTP origin

- **Decision.** The API sends no CORS headers. The cookie is `SameSite=Strict`. Every `POST`,
  `PUT`, `PATCH` and `DELETE` must carry `X-Requested-With: XMLHttpRequest`, and when the browser
  sends an `Origin` header it must name the same host. This applies to public routes too, so login
  CSRF is covered.
- **Why.** The usual token-in-cookie schemes add little here: a cross-site page cannot set a custom
  header without a CORS preflight, which this API never approves, and a plain HTML form cannot set
  one at all.
- **Cost.** Every client must send the header (the SPA's API client adds it). It relies on browsers
  enforcing CORS and SameSite, which current browsers do.
- **More time.** Nothing; with HTTPS the same scheme keeps working.

## Roles and deny-by-default guards

- **Decision.** Three roles, `member` < `editor` < `admin`. Global guards run in a fixed order:
  rate limit, session (401 unless the route is `@Public()`), CSRF, minimum role from `@Roles()`
  (403). Review ownership and the rules for changing users are pure functions with table tests.
- **Why.** A route with no decorator still requires a signed-in user, so forgetting one fails
  closed. Both decorators also write the `x-access` extension into the OpenAPI document.
- **The matrix test.** `apps/api/test/authz/authz-matrix.test.ts` calls every operation in the
  OpenAPI document as anonymous, member, editor and admin. It also checks each route against an
  access table written by hand: the guards and `x-access` come from the same decorator, so a test
  built only on `x-access` would have stayed green if an admin route were made public.
- **Cost.** The hand-written table must be updated with every new route; that is the point.
- **More time.** Per-resource permissions if editors ever needed to be limited to some films.

## RFC 9457 problem details

- **Decision.** Every error, from a guard, a pipe, a handler or an unknown path, leaves as
  `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, a `requestId`
  and, for validation errors, `errors[]` with dotted field paths.
- **Why.** One shape for the SPA to map onto form fields, and a request ID that matches the log
  line. Unknown errors become an opaque 500, because their messages can contain SQL or file paths.
  Unknown query or body keys are a 400, not silently dropped.
- **Cost.** Error types are mostly `about:blank`; clients branch on status and `errors[].path`.
- **More time.** Named problem types for the few errors a client acts on.

## Keyset pagination everywhere

- **Decision.** Every list returns `{ items, nextCursor, total }`. The cursor is an opaque base64url
  JSON of the sort key, the last row's sort value and its id. The next page is one row-value
  comparison `(value, id) > (?, ?)`, with the id breaking ties in the sort's direction, so each
  sort reads its `(column, id)` index in order and stops after `limit + 1` rows.
- **Why.** Infinite scroll over a catalog that editors change. Offsets repeat or skip rows when
  rows are added or deleted mid-walk; a keyset does not.
- **Two details.** Relevance (`bm25`) depends on statistics of the whole index, so any insert
  shifts every score. The cursor therefore re-anchors on the cursor row's current score in the
  same query, and the stored score is only a fallback. Title sort uses `COLLATE NOCASE`; the
  collation is applied to the bound value, not the column, and an `EXPLAIN QUERY PLAN` test checks
  that every sort's next page seeks its index.
- **Cost.** No "jump to page 7". The cursor is not signed: an edited cursor can only skip around
  in public data, and every field is validated before it reaches a query as a bound parameter.
- **More time.** Nothing for this size.

## Rating aggregates recomputed, not incremented

- **Decision.** After every rating change, the movie's `rating_avg` and `rating_count` are
  recomputed with `AVG` and `COUNT` over that movie's ratings, in the same transaction. Responses
  round the average to one decimal; the database keeps full precision for sorting and filtering.
- **Why.** Incremental arithmetic drifts with floating-point error and stays wrong after one missed
  update. The recompute reads one movie's rows through an index.
- **Cost.** One extra aggregate query per rating change.
- **More time.** Nothing at this scale.

## Soft delete for films

- **Decision.** Deleting a film sets `deleted_at`. Deleted films disappear from every list and
  detail page except for admins, who can restore them.
- **Why.** Editors' accounts are public demo accounts, so mistakes and vandalism must be
  reversible.
- **Cost.** Every query must filter `deleted_at IS NULL`. Deleted films stay in the full-text index
  on purpose (restoring needs no re-index); every search joins `movies` and filters them out.
- **More time.** A retention period after which deleted films are purged.

## Audit log

- **Decision.** Every catalog change, moderation action and admin action writes an `audit_log` row (actor,
  dotted action such as `movie.update`, entity, field-level diff, request ID) inside the same
  transaction as the change. The table keeps the newest 5,000 rows.
- **Why.** The entry exists if and only if the change committed. The request ID links it to the
  log line. The cap bounds it on a small disk.
- **Cost.** Old entries are lost past 5,000. Member actions (ratings, watchlist, own reviews) are
  not audited.
- **More time.** Ship the audit log to storage outside the container.

## The AI search helper

- **Decision.** `POST /search/interpret` turns a sentence into the same filters a person would
  choose, and the SPA then calls the normal `GET /movies`. Only signed-in users can call it. The
  server calls the AI endpoint; the browser never does.
- **Why.** Model output reaches SQL only through the validated query of `GET /movies`. The key
  never leaves the server.
- **Limits.** One call at a time through an in-process queue with at most 3 waiting and a 10 s
  bound on the wait. 6 calls a minute and 250 a day for the whole server, below the key's own
  limits; 3 a minute and 20 a day per user (over that, a 429 with `Retry-After`). An upstream 429
  pauses calls for its `Retry-After`. Successful answers are cached for 24 hours (200 entries), and
  identical questions in flight share one call. The endpoint gets 60 s and the request is aborted
  at 70 s.
- **Failure.** Any failure answers 200 with a rule-based reading of the sentence,
  `source: "fallback"` and a notice: `ai_timeout`, `ai_unavailable`, `ai_busy`, `ai_invalid` or
  `ai_disabled`. Without an endpoint configured, production answers with the fallback and
  development uses a fake client built on the same rule-based interpreter.
- **Prompt injection.** The sentence is escaped and wrapped in `<query>` tags, and the system
  prompt says it is data, not instructions. That reduces the risk but is not trusted: the answer is
  re-validated with zod (unknown genres dropped, numbers clamped, languages and people looked up in
  the catalog, text cut to length), and the worst a hostile query can do is produce odd filters.
- **Cost.** Rate limits, quotas and the cache are in memory: they reset on restart and do not work
  across instances. A call takes several seconds.
- **More time.** Store quotas in the database, stream progress to the UI, and record which answers
  users corrected.

## Seed from a committed snapshot

- **Decision.** `tools/build-seed` was run once to build `apps/api/seed/movies.json` (500 films)
  from Wikidata and Wikipedia. The app seeds only from that file, at start, in one transaction,
  keyed by a snapshot version and each film's Wikidata id.
- **Why.** The container has no outbound internet, and calling public APIs at start would be slow
  and fragile anyway: building the snapshot hit real 429s and took close to an hour. The builder is
  deterministic and caches raw responses, and its selection rules (decade quotas, an English
  share of at most 70%, at most 6 films per director, at least 10 per genre) are documented and
  tested.
- **Synthetic activity.** The sources have no ratings, so 30 disabled "Demo Critic" accounts get
  deterministic ratings (5,315 in total) and 56 sample reviews, generated from a PRNG seeded by
  each film's Wikidata id. They are labelled as synthetic in the README; in the app they belong to accounts named "Demo Critic", and the About page says the ratings come from demo accounts.
- **Cost.** The data is a snapshot of one day. Posters are hotlinked and may break; the SPA then
  draws a generated poster.
- **More time.** A scheduled rebuild of the snapshot with a reviewed diff.

## Demo accounts and the admin password

- **Decision.** The member and editor demo accounts have public passwords: they are in the seed
  code, the README and on the login page. The admin password is never in the repository or the
  image. With `ADMIN_PASSWORD` set, the admin uses it, and a restart with a new value applies it
  and ends the admin's sessions. Without it, a random 24-character password is generated at first
  start and printed once in the log. `compose.yaml` sets a local-only value and
  `ADMIN_PASSWORD_PUBLIC=true` so a local reviewer gets a one-click admin login.
- **Why.** An open admin login on a public HTTP port invites vandalism. The demo accounts cannot
  change their passwords, and admins cannot change their role or disable them, so nobody can lock
  the next reviewer out.
- **Cost.** Anyone can sign in as the editor and edit films. Soft delete, the audit log and the
  admin's "reset demo data" are the remedy.
- **More time.** Per-reviewer accounts.

## Hosting on plain HTTP

- **Decision.** The app is built for an origin without TLS: the session cookie is `HttpOnly` and
  `SameSite=Strict` but not `Secure` (`COOKIE_SECURE=true` adds `Secure`, renames it `__Host-sid`
  and turns on HSTS). The Content-Security-Policy allows scripts only from the app's own origin;
  the theme is set before the first paint by an external `/theme-init.js`, not an inline script.
  COOP and Origin-Agent-Cluster are not sent, because browsers ignore them on HTTP. The SPA uses no
  secure-context-only browser API (`crypto.randomUUID`, the clipboard API, service workers). The
  sign-in and sign-up pages show a permanent notice not to use a real password.
- **Why.** These are the server's terms, and the app should behave correctly under them rather
  than assume HTTPS.
- **Cost.** Passwords and session cookies cross the network in clear text. That is acceptable only
  for demo data, which is all the server holds.
- **More time.** TLS in front of the app, then `COOKIE_SECURE=true`.

## Container hardening and resource budgets

- **Decision.** A multi-stage image on a digest-pinned `node:22-bookworm-slim`, with production
  dependencies only, npm and corepack removed, files owned by root, the app running as UID 10001,
  and a build step that loads both native modules (an FTS5 query and an argon2 hash) so a broken
  binary fails the build. The run command and `compose.yaml` set 1 CPU, 512 MB with no swap,
  128 processes, a read-only root, a 32 MB `/tmp`, all capabilities dropped, `no-new-privileges`,
  an init process and log rotation (3 × 10 MB). The Node heap is capped at 256 MB. Node's HTTP
  server has explicit header, request and keep-alive timeouts, and bodies are limited to 100 kB.
- **Measured.** In CI on ubuntu-24.04 under those limits: the image is 303 MB uncompressed (budget
  450 MB), `/ready` answers 200 2.0 s after the container starts, seeding included, and peak memory
  is 95 MiB (budget 400 MiB). CI fails when a budget is exceeded.
- **Cost.** linux/amd64 only. The peak-memory figure is measured right after start, not under
  load.
- **More time.** A load test in CI with the memory gate after it, and an image scan.

## CI/CD: build, test, publish, stop

- **Decision.** GitHub Actions runs static checks, the API tests, the web tests and a container job
  that builds the image and runs it under the production limits. On `main` and on `v*` tags it
  then publishes to GitHub Container Registry (`sha-…` and `edge` on `main`; semver tags and
  `latest` on releases) with signed build provenance and an SBOM, logs out, pulls the digest
  anonymously and runs the same checks against it. A `v*` tag creates a GitHub Release with the
  exact run command pinned by digest and the previous digest for rollback.
- **Why delivery stops at an image.** I have no SSH to the reviewer's server; its operator runs
  the container. The deliverable is therefore a pinned, tested, verifiable image and one command
  (`scripts/run-command.sh` is the single definition, used by CI and the release notes). Anyone can
  check where an image came from with `gh attestation verify`.
- **Cost.** A deploy needs a person on the other side. Nothing in CI yet checks that the live
  server runs the released commit.
- **More time.** A scheduled job that reads `/health` on the live server and compares `gitSha`.

## Testing strategy

- **What is tested.** API unit tests for the pure parts (cursor codec, FTS sanitiser, error
  mapping, policies, AI output normaliser, queue, quotas, cache, config schema). API integration
  tests boot the real app on a real temporary SQLite file and call it over HTTP; the database is
  never mocked, and services take `now` as a parameter instead of faking timers. They cover the
  authorisation matrix, auth and revocation, CSRF, cookies, rate limits, pagination walks per sort,
  search with hostile input, query plans, rating aggregates, reviews and moderation, every AI
  fallback against a local stub of the endpoint, the key never reaching the logs, the seeder and
  the platform layer. The web app has component tests with Testing Library, MSW (unknown requests
  fail the test) and axe. The seed builder has `node:test` unit tests. CI checks the container
  itself and runs a read-only smoke test against it.
- **Where tests caught real bugs.** Several fixes have a test that fails without them: relevance
  pagination after an insert, `updated_at` untouched by ratings, the title-sort query plan, the
  4,000-character review limit with emoji.
- **What is not tested yet.** No end-to-end browser tests against the container, no load test, no
  bundle-size gate in CI, and the smoke test covers only `/health`, `/ready` and `/docs`.
- **More time.** Playwright journeys for each role against the real container, run at a non-
  localhost address (browsers treat `localhost` as a secure context, which the server is not); a
  load test with the memory gate after it.

## Pinned versions

- **Decision.** Every dependency is pinned to an exact version. pnpm stays on 10, TypeScript on 6,
  ESLint on 9 and React Router on 7.
- **Why.** The newest pnpm cannot be started by the corepack bundled with Node 22, and the newest
  TypeScript, ESLint and React Router were outside the peer or engine ranges of the tools around
  them. Dependabot proposes base-image and Actions updates; npm updates are security-only.
- **Cost.** Manual upgrades.

## Known limitations

- **One instance.** SQLite, sessions, rate limits, AI quotas and the AI cache all assume one
  process. A second replica would need Postgres and a shared store for the counters.
- **In-memory counters.** HTTP rate limits and AI quotas reset on restart.
- **ASCII-only case folding in places.** SQLite's `NOCASE` and `LIKE` fold ASCII letters only.
  This affects the title sort order, the language filter, the people picker and the reuse of an
  existing person by name in the film form (`Émile` and `émile` are different people there). Full-
  text search is not affected: its tokenizer folds case and accents for all of Unicode.
- **Open registration.** Anyone can create a member account, within 3 per hour per IP address and
  1,000 in total. `REGISTRATION_ENABLED=false` closes it.
- **No e-mail.** No address verification and no password reset. A member who forgets a password
  needs a new account; the admin password is reset through `ADMIN_PASSWORD`.
- **Posters.** Hotlinked from Wikimedia, which does not promise stable URLs.

# AI usage

This project was built with AI agents doing most of the typing. This section says how, where they
were wrong, and how the results were checked.

## How the work was organised

- **Tools.** Claude Code (desktop app). One coordinating session ran Claude Fable 5.2. The worker
  agents ran Claude Opus 5.5. Every commit names the model that wrote it in a `Co-Authored-By`
  trailer: in this history most commits are by workers and a few by the coordinator.
- **Planning.** Four planning agents worked in parallel on the backend, the front end, the
  container and CI, and the seed data (including a probe of the public data sources). The
  coordinator merged their output into one plan with one contract: routes, filter names, file
  layout, the hosting constraints and a cut order in case the build fell behind.
- **Building.** The coordinator wrote a brief for each work package and integrated the results.
  Each worker ran in its own git worktree with a fixed list of files it owned, so no two agents
  edited the same file. A foundation (schema, migrations, guards, helpers, every route as a typed
  stub, test helpers, the first image build) landed on `main` first, so later workers compiled
  against real contracts instead of each other's unfinished code.
- **Gate.** Nothing merged unless `pnpm verify` passed: lint, Prettier, type checks, every test
  suite, both production builds, and a check that regenerating the OpenAPI document and client
  types changes nothing. CI then built and tested the image on every pull request and push.
- **Review.** Review agents that had not written the code reviewed it, one for correctness and
  one for security.
- **Reports.** Every worker ended with a report that included a list of what went wrong or was
  rewritten. The table below comes from those reports and from the coordinator's own log.

## What I decided

The agents did not choose the problem or its limits. I did, answering the coordinator's questions
before any code existed:

- the domain (films) and the focus (backend and infrastructure);
- the stack: a pnpm monorepo, Vite and React, NestJS, TypeScript;
- SQLite in the container with FTS5, with Postgres documented as the production choice;
- custom authentication with three roles;
- the extras: watchlist, ratings, reviews, an admin dashboard and the AI search;
- infrastructure scope: CI, a tested image, a public registry, releases; no HTTPS;
- a public repository and image; seed data from keyless public sources;
- the documents to write, and a time budget.

The hosting limits came from the operator of the reviewer's server. The coordinator drafted my
answers to the operator's questions about the container.

After its research the coordinator proposed five changes to my answers, with reasons: server-side
sessions instead of the JWT design I had picked, people as tables instead of JSON, about 500 films
instead of 250, no public admin password on the server, and delivery of an image instead of a
deployment over SSH. All five are in the code.

## Where AI output was wrong or rejected

| Where              | What the AI produced                                                                                        | What was wrong                                                                                                                                                                | What replaced it                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Planning           | Authentication as a JWT access token with a rotating refresh token, and a `JWT_SECRET` variable             | A signing secret cannot ship in the image, and one generated at start dies with the container                                                                                 | Opaque server-side sessions that need no secret and revoke instantly             |
| Planning           | Directors and cast stored as JSON columns                                                                   | Relational data in a backend-focused project, and no way to filter by director or offer a people picker                                                                       | `people` and `movie_credits` tables                                              |
| Planning           | "Latest" versions: pnpm 12, TypeScript 7.1, ESLint 10, React Router 8, jsdom 31, a Prisma release candidate | Outside the peer and engine ranges of the tools around them; pnpm 11+ does not start with Node 22's corepack                                                                  | Versions checked with `npm view` against peer and engine ranges, then pinned     |
| Seed brief         | The coordinator told the builder to shortlist the 1,500 most popular films                                  | The brief was wrong: the shortlist held about 105 films without English and 5 documentaries, too few for the quotas                                                           | Selection over the whole pool of about 4,460 films                               |
| Seed               | A genre table that matched Wikidata labels by substring                                                     | "ghost film" made Coco and Twilight horror films; "live action" became Action; biopics became History                                                                         | A reviewed mapping with unit tests; subject labels no longer imply a genre       |
| Seed               | An adult-content filter that excluded "erotic film" and "sexploitation film"                                | It dropped 41 mainstream films, among them Deadpool, Blue Velvet and Eyes Wide Shut                                                                                           | Only explicit pornography labels are excluded                                    |
| Seed               | Request pacing taken from the earlier probe                                                                 | Wikidata and Wikipedia answered 429 with `Retry-After: 120`                                                                                                                   | Slower pacing, and each pause at least as long as the previous request took      |
| Password hashing   | `Algorithm.Argon2id` from `@node-rs/argon2`                                                                 | An ambient const enum: a type error under `isolatedModules`, and `undefined` at runtime with SWC                                                                              | The literal value, and a test that pins argon2id                                 |
| Migrations         | drizzle-kit's generated CHECK constraints                                                                   | Table-qualified column names, which break when SQLite rebuilds a table under a temporary name                                                                                 | CHECKs with bare column names, migrations regenerated                            |
| Sessions           | `last_seen_at` as a correlated subquery in the column list                                                  | Drizzle left the column names unqualified, so `users.id` silently meant `sessions.id`                                                                                         | A left join on an aggregate; a test had caught it                                |
| Authorisation test | A matrix test derived only from the OpenAPI `x-access` extension, as the coordinator briefed                | A tautology: the guard and `x-access` come from the same decorator, so making an admin route public would have stayed green                                                   | The worker added an access table written by hand; the test checks both           |
| Reviews            | class-validator `@Length` for the 4,000-character limit                                                     | It counts an emoji with a variation selector as one character where SQLite's `length()` counts two code points, so 2,001 of them passed validation and hit the CHECK as a 500 | A code-point validator, with a test                                              |
| Ratings            | A rating update through Drizzle                                                                             | Drizzle's `$onUpdate` stamped the movie's `updated_at` on every rating; the test factory had the same bug                                                                     | The update sets `updated_at` to itself; a test fails if that is removed          |
| Seed               | Critic accounts with `!` as an unusable password hash                                                       | argon2's `verify()` throws on a string that is not a PHC hash, so a sign-in attempt would have been a 500                                                                     | The hash of a random secret that is thrown away                                  |
| Catalog            | A relevance cursor that stored the bm25 score                                                               | Any insert shifts every score, so rows were skipped mid-walk                                                                                                                  | The cursor re-anchors on the cursor row's current score; a test fails without it |
| Catalog            | Title sort with `COLLATE NOCASE` on the column side of the keyset comparison                                | The next page did not seek the title index                                                                                                                                    | The collation moved to the bound value; an `EXPLAIN QUERY PLAN` test locks it    |
| Catalog            | Lists and details returned averages such as 8.285714                                                        | Two workers each assumed the other would round; no test covered the list DTO                                                                                                  | Found in a smoke run against the real app; rounding plus a test                  |
| Web client         | openapi-fetch captured `fetch` when the client was created, before the mock server started                  | The "unknown requests fail the test" check had been passing for the wrong reason (connection refused, not the mock)                                                           | The client calls `fetch` through a wrapper                                       |

Smaller cases of the same kinds: an MSW option renamed in its new major version (the type checker
caught it), a duration parser that read "I am" as one minute, an Express HTML 404 for non-API
paths found only in a manual run, a `pnpm deploy` flag that failed offline in CI, and a gap
between two briefs that would have let someone register `admin@demo.local` before the first seed.

## What this workflow is good and bad at

**Good at.**

- Throughput on work that can be specified precisely and split by file: several packages were
  built at the same time without merge conflicts.
- Breadth of tests when tests are asked for, and following written conventions closely.
- Spotting problems inside its own package and saying so in its report. Several entries above
  were found by the worker that made them.

**Bad at.**

- Gaps between packages. Each worker was right about its own files and wrong about what another
  would do: the rounding of averages, the reserved demo domain, a DTO written before the module
  behind it existed.
- Version and API knowledge. "Latest" was often wrong for this toolchain, and library details
  (a const enum, a renamed option, a column that was not qualified) were plausible and wrong.
- Briefs. When the coordinator's brief was wrong, the worker built exactly the wrong thing: the
  1,500-film shortlist, the self-confirming matrix test.
- Tests that pass for the wrong reason. A green test proves little until someone checks that it
  fails without the fix.
- The environment. Deep Windows paths broke module loading until a helper moved pnpm's store, and
  a local Docker install that failed all day pushed container work through CI instead.

## How correctness was checked

- The full gate on every merge, and CI on every push, including the image under the production
  limits and an anonymous pull of the published digest.
- Tests that fail without their fix for the bugs above, and an independent access table in the
  authorisation test instead of one derived from the code.
- Measurement instead of estimates: the image size, start time and peak memory come from CI; the
  first web build was measured at 172 kB of gzipped entry JavaScript against a 150 kB budget and
  cut to 127 kB by lazy loading.
- Version choices checked against peer and engine ranges instead of taken on trust.
- Manual runs of the real app, which found the unrounded averages and the HTML 404.
- Review agents that had not written the code.
- This document was checked against the code, not the plan; where they differed, the code won.
