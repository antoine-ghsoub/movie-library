# Movie Library

A web app for browsing, searching and rating a catalog of 500 films, with accounts in three roles.
A NestJS API and a React single-page app, written in TypeScript, ship together as one Docker image
with SQLite inside it. The work focused on the backend and the infrastructure.

- [Try it](#try-it)
- [What it does](#what-it-does)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Project layout](#project-layout)
- [Testing](#testing)
- [API documentation](#api-documentation)
- [Data sources and licences](#data-sources-and-licences)
- [Further reading](#further-reading)

## Try it

You need Docker. Nothing else is installed and no key or secret is needed.

**From source**, with the same limits and hardening as the reviewer's server (1 CPU, 512 MB, no
swap, read-only root filesystem, non-root user):

```sh
git clone https://github.com/antoine-ghsoub/movie-library.git
cd movie-library
docker compose up --build
```

**Or the published image** (built and tested by CI from `main`):

```sh
docker run -d --name movielib -p 4100:4100 -v movielib-data:/data \
  ghcr.io/antoine-ghsoub/movie-library:edge
```

The image is built for `linux/amd64` only. On an ARM machine add `--platform linux/amd64`. The
production command, with every limit and the image pinned by digest, is in the
[runbook](docs/runbook.md#run).

Then open <http://localhost:4100>. The API reference is at <http://localhost:4100/docs>. The first
start creates the database and loads the films; `/ready` answers 200 about two seconds after the
container starts.

### Demo accounts

| Role   | E-mail              | Password           | What the role can do                                                                                                                                                        |
| ------ | ------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Member | `member@demo.local` | `demo-member-2026` | Browse and search; keep a watchlist; rate films 1 to 10; write, edit and delete their own reviews; use the AI search.                                                       |
| Editor | `editor@demo.local` | `demo-editor-2026` | Everything a member can do, plus add, edit and delete films, hide and show reviews, delete any review and see the moderation queue.                                         |
| Admin  | `admin@demo.local`  | not published      | Everything an editor can do, plus restore deleted films, change roles, disable accounts, sign users out, and see the audit log, statistics, runtime figures and the export. |

These member and editor passwords are public on purpose. The login page offers them as one-click
sign-ins. Demo accounts are shared, so their passwords cannot be changed and an admin cannot
change their role or disable them.

The admin password is never in the repository or the image:

- `docker compose up` gives the admin a documented local-only password and shows it on the login
  page as a third one-click sign-in. If you export an `ADMIN_PASSWORD` of your own first, compose
  uses it and never shows it.
- With `docker run` and no `ADMIN_PASSWORD`, the app generates one at first start and prints it once
  in the log: `docker logs movielib 2>&1 | grep ADMIN_PASSWORD`.
- On the reviewer's server the operator sets `ADMIN_PASSWORD`; the value is sent separately.

> **Plain HTTP.** The demo is served over HTTP without TLS, so passwords travel in clear text. Use
> the demo accounts or a throwaway password, never a real one. The sign-in and sign-up pages say
> the same.

Registration is open (3 sign-ups per hour per IP address, 1,000 accounts at most) and can be
switched off with `REGISTRATION_ENABLED=false`. There is no e-mail, so there is no e-mail
verification or password reset.

To stop: `docker compose down` (add `--volumes` to delete the data), or
`docker rm -f movielib && docker volume rm movielib-data`.

## What it does

How each item of the challenge brief is met, and where to look.

| Brief item                | How it is met                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Where                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| React front end           | React 19 single-page app built with Vite: React Router, TanStack Query, Tailwind CSS 4 and Radix-based components.                                                                                                                                                                                                                                                                                                                                                                            | [`apps/web`](apps/web)                                                                                   |
| Node.js API               | NestJS 12 on Express 5, ES modules, REST under `/api/v1`.                                                                                                                                                                                                                                                                                                                                                                                                                                     | [`apps/api`](apps/api)                                                                                   |
| TypeScript                | Strict TypeScript in every package. The front end's API types are generated from the API's own OpenAPI document.                                                                                                                                                                                                                                                                                                                                                                              | [`packages/api-client`](packages/api-client)                                                             |
| Docker                    | One multi-stage image: non-root user, read-only root filesystem, health check, graceful shutdown. `compose.yaml` mirrors the production limits.                                                                                                                                                                                                                                                                                                                                               | [`Dockerfile`](Dockerfile), [`compose.yaml`](compose.yaml)                                               |
| Deployment                | CI builds the image and runs it under the production limits: container checks, an HTTP smoke test, a load test, memory and disk checks after it, and persistence across a restart and a new container. It then publishes the image to GitHub Container Registry with signed build provenance and an SBOM, pulls it anonymously and tests it again. Version tags create a release with the exact run command. A manual workflow checks the live server. The reviewer's server runs that image. | [`.github/workflows/ci.yml`](.github/workflows/ci.yml), [runbook](docs/runbook.md)                       |
| Authentication            | E-mail and password, argon2id hashes, opaque server-side sessions in an HttpOnly, SameSite=Strict cookie. Sessions end at once on sign-out, role change, disable or password change. Sign-in is rate limited per address and e-mail and per address alone, and the hashing queue is bounded.                                                                                                                                                                                                  | [ADR 0004](docs/adr/0004-server-side-sessions.md)                                                        |
| Roles                     | `member` < `editor` < `admin`. Every route is denied unless it is marked public or given a minimum role, and a test calls every route as every role.                                                                                                                                                                                                                                                                                                                                          | [ADR 0006](docs/adr/0006-deny-by-default-roles.md)                                                       |
| Search                    | SQLite FTS5 full-text search over titles, original titles, summaries, directors and cast; accent- and case-insensitive, prefix match on the last word, ranked by bm25.                                                                                                                                                                                                                                                                                                                        | [`movie-list-sql.ts`](apps/api/src/modules/movies/movie-list-sql.ts)                                     |
| Filtering                 | Genres (all of them must match), year range, runtime range, minimum rating, language and person, with seven sort orders. The same parameter names are used by the API, the SPA's URL and the AI search.                                                                                                                                                                                                                                                                                       | [API guide](docs/api.md#browsing-and-searching-movies)                                                   |
| Seed of 200+ records      | 500 real films, 3,248 people, 5,315 synthetic ratings and 56 sample reviews, loaded at first start from a committed snapshot. No network access at start.                                                                                                                                                                                                                                                                                                                                     | [ADR 0009](docs/adr/0009-seed-from-snapshot.md), [`tools/build-seed`](tools/build-seed)                  |
| Create, update, delete    | Editors create, edit and delete films (deletes are soft; an admin can restore). Members write, edit and delete their own reviews. Every editor and admin change is written to the audit log in the same transaction.                                                                                                                                                                                                                                                                          | [`movies.service.ts`](apps/api/src/modules/movies/movies.service.ts)                                     |
| Responsive                | Mobile navigation in a sheet, and layouts built with Tailwind breakpoints.                                                                                                                                                                                                                                                                                                                                                                                                                    | [`apps/web/src/components/layout`](apps/web/src/components/layout)                                       |
| Tests                     | Vitest for the API (unit tests, and integration tests on real SQLite files) and the web app (Testing Library, MSW, axe); `node:test` for the seed builder; a Playwright suite in a real browser; container, smoke, load and persistence checks in CI.                                                                                                                                                                                                                                         | [Testing](#testing)                                                                                      |
| Infinite scroll (extra)   | The catalog loads the next page as you scroll (a "Load more films" button that an `IntersectionObserver` presses early). Every list is keyset-paginated (`nextCursor`), so pages never repeat or skip rows while the catalog changes.                                                                                                                                                                                                                                                         | [ADR 0007](docs/adr/0007-keyset-pagination.md)                                                           |
| Accessibility (extra)     | Skip link, landmarks, focus moved to the page heading and announced on route change, live regions, Radix primitives, jsx-a11y lint rules and axe checks in component tests.                                                                                                                                                                                                                                                                                                                   | [`apps/web/src/app`](apps/web/src/app)                                                                   |
| Animation, polish (extra) | Dark and light themes applied before the first paint, self-hosted fonts, route view transitions, a generated poster when an image is missing or fails, and every animation turned off under `prefers-reduced-motion`.                                                                                                                                                                                                                                                                         | [`apps/web/src/lib`](apps/web/src/lib), [`apps/web/src/components/media`](apps/web/src/components/media) |
| API documentation (extra) | Swagger UI at `/docs`, generated from the code. The committed spec is checked for drift in CI. A short guide covers sign-in, errors, pagination and the access level of every route.                                                                                                                                                                                                                                                                                                          | [API guide](docs/api.md)                                                                                 |
| Watchlist (extra)         | Members add and remove films (idempotent `PUT` and `DELETE`); the list is newest first.                                                                                                                                                                                                                                                                                                                                                                                                       | [`watchlist`](apps/api/src/modules/watchlist)                                                            |
| Ratings (extra)           | One score from 1 to 10 per member and film. The film's average and count are recomputed from the ratings table in the same transaction.                                                                                                                                                                                                                                                                                                                                                       | [`ratings`](apps/api/src/modules/ratings)                                                                |
| Reviews (extra)           | One plain-text review per member and film, up to 4,000 characters (counted as Unicode code points, like the database's CHECK).                                                                                                                                                                                                                                                                                                                                                                | [`reviews`](apps/api/src/modules/reviews)                                                                |
| Moderation (extra)        | Editors see a queue of all reviews, hide and show them, and delete any. Hidden reviews stay visible to their author.                                                                                                                                                                                                                                                                                                                                                                          | [`reviews.policy.ts`](apps/api/src/modules/reviews/reviews.policy.ts)                                    |
| Admin dashboard (extra)   | Users (role, disable, sign out everywhere, with guards for one's own account, demo accounts and the last admin), audit log, statistics, process and database figures, JSON export and a demo-data reset.                                                                                                                                                                                                                                                                                      | [`admin`](apps/api/src/modules/admin), [`users`](apps/api/src/modules/users)                             |
| AI search (extra)         | A signed-in user types a sentence ("90s sci-fi under two hours"); the server asks a model for filters, validates them and the app runs the normal search. Every failure falls back to a rule-based reading of the sentence with a notice saying why. One call at a time, per-user and global quotas, a cache.                                                                                                                                                                                 | [ADR 0008](docs/adr/0008-ai-search-helper.md)                                                            |

The pages of the web app and who may open them:

| Path                                           | Who           | Purpose                                        |
| ---------------------------------------------- | ------------- | ---------------------------------------------- |
| `/`                                            | everyone      | Browse, search, filter and sort; Ask AI        |
| `/movies/:id`                                  | everyone      | Film details and reviews                       |
| `/about`                                       | everyone      | What the app is, data credits, running version |
| `/watchlist`                                   | member and up | Own watchlist                                  |
| `/account`                                     | member and up | Who you are signed in as; change your password |
| `/movies/new`, `/movies/:id/edit`              | editor and up | Film form                                      |
| `/moderation`                                  | editor and up | Review queue                                   |
| `/admin/users`, `/admin/audit`, `/admin/stats` | admin         | Admin dashboard                                |
| `/login`, `/register`                          | signed out    | Sign in, sign up, demo sign-in buttons         |

The route guards in the browser are a convenience. The API enforces the same rules on every request.

## Local development

Requirements: Node 22 (22.16 or later; `.nvmrc` pins 22.24.0) and pnpm 10 through corepack. The
exact pnpm version comes from the `packageManager` field of `package.json`. pnpm 11 and later do
not start with the corepack bundled with Node 22.

```sh
corepack enable pnpm
pnpm install
pnpm dev
```

`pnpm dev` starts both apps:

- the API on <http://localhost:4100>, rebuilt and restarted on every change;
- the web app on <http://localhost:5173>, which proxies `/api`, `/docs`, `/health` and `/ready` to
  the API. Open this one.

In development the database is `apps/api/data/app.db`. The AI search uses a built-in fake that
reads the sentence with the rule-based interpreter. Without `ADMIN_PASSWORD`, the admin password is
generated at first start and printed in the API log. Delete `apps/api/data/` to start from scratch.

Before you push, run the same gate as CI:

```sh
pnpm verify
```

It runs lint, the Prettier check, type checks, every test suite, both production builds, and
`check:api`, which regenerates the OpenAPI document and the client types and fails if they differ
from the committed files.

Other commands:

| Command                                                       | What it does                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| `pnpm test`                                                   | All tests: API, web, seed builder                             |
| `pnpm --filter @movielib/api test test/movies/search.test.ts` | One API test file                                             |
| `pnpm gen:api`                                                | Regenerate `packages/api-client` after a route or DTO change  |
| `pnpm --filter @movielib/api db:generate`                     | Generate a migration from `apps/api/src/db/schema.ts`         |
| `pnpm format`                                                 | Format every file with Prettier                               |
| `docker compose up --build`                                   | Build and run the production image locally                    |
| `scripts/smoke.sh http://localhost:4100`                      | HTTP smoke test against a running instance (bash, curl, node) |

**Windows and long paths.** Node 22 on Windows cannot load a file whose absolute path reaches 260
characters, and pnpm's store nests packages deeply. If the checkout sits in a deep folder (a git
worktree, for example), run this once before `pnpm install`:

```sh
node scripts/use-short-virtual-store.mjs
```

It writes a git-ignored `.npmrc` that moves pnpm's virtual store to a short folder in your home
directory. Delete `node_modules` first if it already exists. Docker and CI do not need it.

See [CONTRIBUTING.md](CONTRIBUTING.md) for conventions and how to add an endpoint or a migration.

## Configuration

Every variable is optional. The app validates them at start and exits with a message that lists
the names of the invalid variables, never their values. An empty value counts as unset. Boolean
variables accept only `true`, `false`, `1` or `0`.

| Variable                | Default                             | Meaning                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`              | `development` (image: `production`) | `development`, `production` or `test`. Without an AI endpoint, production switches AI search off; the other modes use the built-in fake.                                                                                                 |
| `HOST`                  | `0.0.0.0`                           | Address the HTTP server listens on.                                                                                                                                                                                                      |
| `PORT`                  | `4100`                              | Port the HTTP server listens on.                                                                                                                                                                                                         |
| `DATA_DIR`              | `./data` (image: `/data`)           | Folder of `app.db`. A relative path is resolved against `apps/api`.                                                                                                                                                                      |
| `WEB_DIST`              | unset (image: `/app/public`)        | Folder of the built SPA. When unset, or without an `index.html`, the API serves no SPA (development uses the Vite server instead).                                                                                                       |
| `AI_API_URL`            | unset                               | Base URL of the AI endpoint (`http` or `https`); the app calls `{AI_API_URL}/api/structured`. Needs `AI_API_KEY`.                                                                                                                        |
| `AI_API_KEY`            | unset                               | Bearer key for the AI endpoint. Needs `AI_API_URL`.                                                                                                                                                                                      |
| `ADMIN_PASSWORD`        | unset                               | Password of `admin@demo.local`, 12 to 128 characters. Applied at every start when it differs from the stored one, which also ends that admin's sessions. When unset, a password is generated once at first start and printed in the log. |
| `ADMIN_PASSWORD_PUBLIC` | `false`                             | Shows the admin login next to the other demo logins (`GET /meta`). For local review only; `compose.yaml` sets it.                                                                                                                        |
| `REGISTRATION_ENABLED`  | `true`                              | `false` closes sign-up; the demo accounts still work.                                                                                                                                                                                    |
| `POSTERS`               | `remote`                            | `remote` uses the Wikimedia poster URLs; `generated` replaces every poster with a generated one.                                                                                                                                         |
| `COOKIE_SECURE`         | `false`                             | `true` when HTTPS terminates in front of the app: the cookie becomes `Secure` and is named `__Host-sid`, and HSTS and `upgrade-insecure-requests` are sent.                                                                              |
| `TRUST_PROXY`           | `false`                             | `true` when exactly one reverse proxy sits in front of the app, so its `X-Forwarded-*` headers give the client address and host.                                                                                                         |
| `LOG_LEVEL`             | `info`                              | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`.                                                                                                                                                                          |
| `RATE_LIMIT_DISABLED`   | `false`                             | Switches the HTTP rate limiter off. For load tests only.                                                                                                                                                                                 |
| `SEED_ON_START`         | `true`                              | Load the film snapshot and the demo accounts at start. The tests switch it off.                                                                                                                                                          |
| `APP_VERSION`           | `0.0.0-dev`                         | Version reported by `/health`. Set by CI as a build argument.                                                                                                                                                                            |
| `GIT_SHA`               | `unknown`                           | Commit reported by `/health`. Set by CI as a build argument.                                                                                                                                                                             |
| `BUILD_TIME`            | unset                               | Build time reported by `/health` as `builtAt`. Set by CI as a build argument.                                                                                                                                                            |

The image also sets `NODE_OPTIONS=--max-old-space-size=256`, which caps the JavaScript heap well
inside the 512 MB container limit.

## Project layout

```text
apps/
  api/                 NestJS API (ES modules)
    src/config/        environment schema (zod)
    src/db/            Drizzle schema, connection, pragmas
    src/common/        guards, access decorators, sessions, passwords, errors, pagination, FTS sanitiser, audit
    src/platform/      HTTP setup: logging, security headers, static SPA, timeouts, 404 fallback
    src/modules/       one folder per feature: auth, users, movies, people, genres, catalog,
                       watchlist, ratings, reviews, search (AI), audit, admin, meta, health
    src/seed/          seeder, demo accounts, synthetic ratings and reviews
    migrations/        SQL migrations (generated, plus hand-written FTS5 and genres)
    seed/movies.json   the committed film snapshot
    test/              integration tests and their helpers
  web/                 React SPA (Vite)
    src/app/           router, providers, navigation, route announcer
    src/api/           typed API client, error mapping, query options
    src/features/      one folder per feature: catalog, movie-detail, engagement, movie-editor,
                       moderation, ai-search, auth, admin
    src/components/    UI primitives, layout, feedback, media (posters, ratings)
packages/api-client/   openapi.json generated from the API, and the TypeScript types generated from it
tools/build-seed/      one-off builder of the film snapshot (Wikidata and Wikipedia)
scripts/               smoke, load and persistence tests, container checks, run command, build helpers
docs/                  architecture, ADRs, runbook, API guide
```

## Testing

```sh
pnpm test                               # everything
pnpm --filter @movielib/api test        # API only
pnpm --filter @movielib/web test        # web only
pnpm test:tools                         # seed builder only
```

- **API.** Vitest with SWC for the decorators. Unit tests sit next to the code
  (`apps/api/src/**/*.test.ts`). Integration tests in `apps/api/test` boot the whole Nest app on a
  fresh SQLite file in a temporary folder and call it over HTTP with supertest; the database is
  never mocked. Among them: the authorisation matrix (every route, every role), auth and session
  revocation, CSRF, cookie attributes, rate limits, pagination walks for every sort, full-text
  search with hostile input, an `EXPLAIN QUERY PLAN` check on the list queries, rating aggregates,
  review ownership and moderation, every AI fallback against a local stub of the AI endpoint, the
  API key never reaching the logs, a restart on a seeded database changing nothing, security
  headers and the static site.
- **Web.** Vitest, Testing Library and MSW in jsdom, with axe checks. Unknown requests fail the
  test.
- **Seed builder.** `node:test` unit tests for its pure functions.
- **Container.** CI runs the image under the production limits and checks the platform, image
  size, user, read-only root, writable `/data` and `/tmp`, applied limits, cold start, peak memory
  and Docker's health status (`scripts/container-checks.sh`). Then an HTTP smoke test
  (`scripts/smoke.sh`: SPA, probes, security headers, catalog, search, filters, sign-ins, role
  refusals, an editor write), a 60-second load test (`scripts/load.mjs`), memory and disk checks
  after it, and a persistence check across a restart and a new container on the same volume
  (`scripts/persistence.mjs`). The measured figures are in
  [DECISIONS.md](DECISIONS.md#container-hardening-and-resource-budgets).
- **End to end.** A Playwright suite in `e2e/` drives the real built app in a browser, with a
  stand-in for the AI endpoint. It runs locally with `pnpm e2e`; see `e2e/README.md`.

`pnpm test` prints the current number of tests per suite. What is not tested yet, and why, is in
[DECISIONS.md](DECISIONS.md#testing-strategy).

## API documentation

- Swagger UI: <http://localhost:4100/docs>, generated from the controllers and DTOs.
- The raw document: `/docs/openapi.json` and `/docs/openapi.yaml`. The same document is committed
  as [`packages/api-client/openapi.json`](packages/api-client/openapi.json), and CI fails if the
  code and the committed file differ.
- [API guide](docs/api.md): base path, sign-in and the CSRF header, the error format, pagination,
  rate limits and the access level of every route.

## Data sources and licences

- **Film facts** (titles, years, runtimes, people, genres, languages, countries, IMDb ids) come from
  [Wikidata](https://www.wikidata.org/), released under
  [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
- **Summaries** come from English Wikipedia and are licensed
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). They are shortened and cleaned
  (see [`tools/build-seed`](tools/build-seed/README.md)). Every film keeps a link to its source
  article (`wikipediaUrl`).
- **Poster images** are hotlinked from Wikimedia servers by URL. They are not stored in this
  repository or the image, and they remain the property of their copyright holders. Most are
  non-free files used on Wikipedia under fair use; they are shown here only to identify the films
  in a non-commercial demo. `POSTERS=generated` replaces all of them with generated posters.
- **Ratings and reviews** in the seed are synthetic. The sources have none, so the seeder generates
  them deterministically for 30 disabled "Demo Critic" accounts that nobody can sign in to. They
  reflect nobody's opinion.

The snapshot was built once with [`tools/build-seed`](tools/build-seed/README.md). The app never
calls Wikidata or Wikipedia.

### Notice

The MIT licence in [LICENSE](LICENSE) covers the source code of this repository. It does not cover
the film data in `apps/api/seed/movies.json` or the poster images it links to. Wikidata facts are
CC0, Wikipedia text is CC BY-SA 4.0, and each poster image carries its own terms.

## Further reading

| Document                                     | Contents                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| [DECISIONS.md](DECISIONS.md)                 | Architecture and trade-offs; how AI tools were used                         |
| [docs/architecture.md](docs/architecture.md) | Components, request flow, data model, auth, search, AI flow, build pipeline |
| [docs/adr/](docs/adr/README.md)              | One short record per major decision                                         |
| [docs/runbook.md](docs/runbook.md)           | Running, upgrading, backing up and troubleshooting the container            |
| [docs/api.md](docs/api.md)                   | API guide                                                                   |
| [docs/checklist.md](docs/checklist.md)       | Every brief item, where it is met and how to see it                         |
| [CONTRIBUTING.md](CONTRIBUTING.md)           | Workflow, conventions, adding endpoints and migrations                      |

## License

[MIT](LICENSE), for the code. See the [notice](#notice) for the data and images.
