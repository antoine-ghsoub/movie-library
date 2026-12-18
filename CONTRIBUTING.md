# Contributing

How to work on this repository: setup, the gate every change must pass, and the steps for the two
most common changes, a new endpoint and a new migration.

## Setup

Node 22 (22.16 or later) and pnpm 10 through corepack. The pnpm version is pinned in the
`packageManager` field of `package.json`.

```sh
corepack enable pnpm
pnpm install
pnpm dev
```

On Windows, in a deep folder or a git worktree, run `node scripts/use-short-virtual-store.mjs`
once before `pnpm install` (see the [README](README.md#local-development)).

## Workflow

1. Branch from `main`.
2. Make small commits, each one a logical step that builds and passes its tests.
3. Run `pnpm verify` before you push.
4. Open a pull request. CI runs the same checks and also builds the image and runs it under the
   production limits. Merge only when CI is green.

Pushes to `main` publish the image with the `edge` tag. A `v*` tag publishes a release.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, in the
imperative, lower case, no full stop.

| Type       | For                                 |
| ---------- | ----------------------------------- |
| `feat`     | A new behaviour                     |
| `fix`      | A bug fix                           |
| `test`     | Tests only                          |
| `refactor` | A change that keeps behaviour       |
| `docs`     | Documentation only                  |
| `build`    | Dockerfile, compose, build scripts  |
| `ci`       | GitHub Actions                      |
| `chore`    | Tooling and repository housekeeping |
| `style`    | Formatting only                     |

Scopes in use: `api`, `web`, `db`, `seed`, `api-client`, `infra`. Examples from the history:

```text
feat(api): implement the watchlist
fix(api): allow longer cursors and retire the stub-route tests
test(web): cover the API layer, session and settings
build: precompress the SPA in the image and run the seed-tool tests in CI
```

## The gate: `pnpm verify`

```sh
pnpm verify
```

It runs, in order, and stops at the first failure:

| Step                | What it checks                                                                     |
| ------------------- | ---------------------------------------------------------------------------------- |
| `pnpm lint`         | ESLint over the whole repository                                                   |
| `pnpm format:check` | Prettier, Markdown included                                                        |
| `pnpm typecheck`    | `tsc --noEmit` in every package                                                    |
| `pnpm test`         | API, web and seed-builder tests                                                    |
| `pnpm build`        | Production builds of the API and the web app                                       |
| `pnpm check:api`    | Regenerates `packages/api-client` and fails if it differs from the committed files |

`pnpm format` fixes formatting. CI also runs `shellcheck` on `scripts/*.sh` and
`.github/scripts/*.sh`, and lints the Dockerfile with `docker buildx build --check`.

## Adding an API endpoint

The API is NestJS with ES modules. Code for a feature lives in
`apps/api/src/modules/<feature>/`. Each layer has one job:

1. **DTO** (`dto/*.dto.ts`). Every property has an explicit `@ApiProperty()` or
   `@ApiPropertyOptional()` and its class-validator decorators; there is no Swagger compiler
   plugin. Declare every conversion (`@Type(() => Number)`); there is no implicit conversion, and
   unknown properties are rejected with a 400. For a list, extend `PageQueryDto` and declare a named
   page class: `export class FooPage extends PageOf(FooDto) {}`.
2. **Controller** (`<feature>.controller.ts`). Mark every route with exactly one of `@Public()` or
   `@Roles('member' | 'editor' | 'admin')`. A route with neither still requires a signed-in user,
   but the OpenAPI test fails. Use `@CurrentUser()`, `@RequestId()` and `ParseIdPipe` for ids, a
   preset from `common/security/throttle.ts` with `@Throttle()` on sensitive routes, and
   `@ApiProblems(...)` for the error statuses the route can return. The handler method name becomes
   the client's operation name, so it must be unique across controllers.
3. **Service** (`<feature>.service.ts`). Business rules and transactions.
   `DatabaseService.transaction()` is synchronous: never `await` inside it, so hash passwords or
   call the network before opening it. Every change made by an editor or an admin writes an audit
   entry with `AuditService.record(tx, …)` inside the same transaction. Throw
   `ProblemException({ status, detail, errors })` or a Nest exception; UNIQUE violations become 409
   and CHECK violations 400 on their own.
4. **Repository** (`<feature>.repository.ts`). All Drizzle and SQL access. Only repositories, the
   DB module, the seeder and the test factories import Drizzle or the schema. User text reaches SQL
   only as bound parameters; full-text queries go through `toFtsQuery()`.
5. **Module.** Register the controller and providers in `<feature>.module.ts`.
6. **Tests.** An integration test in `apps/api/test/<feature>/`, and unit tests next to any pure
   function. Add the route to `ACCESS_POLICY` in `apps/api/test/authz/authz-matrix.test.ts`; the
   matrix fails until you do.
7. **Contract.** Run `pnpm gen:api` and commit both generated files,
   `packages/api-client/openapi.json` and `packages/api-client/src/schema.d.ts`. The web app gets
   the new types from there.

Rules that trip people up:

- Relative imports end in `.js` (`import { X } from './x.service.js'`).
- A class injected by its type needs a value import, not `import type`. Interfaces and symbols
  need `@Inject(TOKEN)`.
- `isolatedModules` is on: no ambient const enums.
- Nothing may touch the database in a constructor or a provider factory: `src/openapi.ts` builds
  the app without initialising it. Start-up work goes in `onApplicationBootstrap`.
- Read configuration only through `@Inject(APP_CONFIG) config: AppConfig`. A new environment
  variable goes in `apps/api/src/config/app-config.ts` and in the README's configuration table.

## Adding a migration

1. Change `apps/api/src/db/schema.ts`.
2. Generate the SQL:

   ```sh
   pnpm --filter @movielib/api db:generate
   ```

3. Read the generated file in `apps/api/migrations/` before you commit it.
4. Run the API tests; every test app applies all migrations to a fresh database.

Rules:

- Never edit a migration that has been committed. Write a new one.
- Additive only: new tables, new nullable columns or columns with defaults, new indexes. The app
  applies migrations at start and an older image must still run against the newer database for a
  rollback.
- Write CHECK constraints with bare column names (`year`, not `${t.year}`). drizzle-kit would
  qualify them with the table name, which breaks SQLite table rebuilds.
- For SQL that Drizzle cannot express (FTS5, triggers, reference rows), create an empty migration
  registered in the journal and write it by hand:

  ```sh
  pnpm --filter @movielib/api exec drizzle-kit generate --custom --name=<name>
  ```

## Tests

API (`apps/api`):

- Vitest with globals off: import `describe`, `it` and `expect` from `vitest`.
- Unit tests next to the code as `src/**/*.test.ts`. Integration tests in
  `apps/api/test/<feature>/*.test.ts`.
- `createTestApp()` boots the real app on a temporary SQLite file; open one per test file and
  close it in `afterAll`. `loginAs(t, role)` and `anonymous(t)` return supertest agents that already
  send the CSRF header. Factories (`createUser`, `createMovie`, `createReview`, `createRating`)
  insert rows directly. See [`apps/api/test/helpers/README.md`](apps/api/test/helpers/README.md).
- Never mock the database. Pass `now` into services instead of faking timers.
- Test behaviour and failure paths: validation errors, 401, 403, 404, 409, edge cases. Assert the
  problem body (`status`, `errors[].path`).
- When a test guards a bug fix, check that it fails without the fix.

Web (`apps/web`):

- Vitest, Testing Library and MSW in jsdom, globals off. Tests sit next to the code as
  `*.test.ts(x)`.
- Render with `renderWithProviders()` or `renderApp()` from `src/test/render.tsx`. Mock the API
  with the typed helpers in `src/test/msw.ts`; default handlers are in `src/test/handlers/`. A
  request with no handler fails the test.
- Check accessibility with `expectNoAxeViolations()` from `src/test/axe.ts`.

Seed builder (`tools/build-seed`): `node:test`, run with `pnpm test:tools`. After rebuilding the
snapshot, run `node tools/build-seed/build.mjs --check`.

## Code style

- Prettier formats everything (single quotes, 100 columns). ESLint uses the recommended sets of
  `@eslint/js`, `typescript-eslint`, `react-hooks` and `jsx-a11y`.
- LF line endings, UTF-8, a final newline (`.editorconfig`, `.gitattributes`).
- Strict TypeScript with `noUncheckedIndexedAccess`.
- Boring and explicit beats clever. Comments say why, not what.
- Dependencies are pinned to exact versions (`savePrefix: ''`). Add one only when it is needed,
  and say why in the commit message.
- The web app must not use browser APIs that need a secure context (`crypto.randomUUID`,
  `navigator.clipboard`, service workers): the demo server is plain HTTP.
- The web app imports from `@/` (`apps/web/src`). The API client never sends parameters the API
  does not declare: unknown keys are a 400.
- No secrets, server addresses or personal data in the repository.
