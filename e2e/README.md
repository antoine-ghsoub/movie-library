# End-to-end tests

Playwright drives Chromium against the real built app: the API serves the SPA from one Node
process, as in the production image, with a fresh SQLite database for every run.

## Run locally

```sh
pnpm exec playwright install chromium   # once
pnpm e2e                                # builds first if apps/*/dist is missing
pnpm e2e -- e2e/foundation              # one folder, or one file
pnpm e2e -- --headed --workers 1        # watch it
pnpm e2e:typecheck                      # type-check the suite
```

`pnpm e2e` does not rebuild a stale build: run `pnpm build` after changing the app.

What the suite starts (see `playwright.config.ts`):

| Process | Address          | Notes                                               |
| ------- | ---------------- | --------------------------------------------------- |
| App     | `127.0.0.1:4310` | `node apps/api/dist/main.js`, `NODE_ENV=production` |
| AI stub | `127.0.0.1:4311` | `e2e/support/ai-stub.mjs`                           |

Every run creates a temporary folder (`movielib-e2e-*` in the system temp folder) holding the
database, a copy of the built SPA and the saved sign-ins; it is deleted at the end, or by the next run where Windows still held the database file. The admin password and the AI key are random values made for the
run and never written to the repository. The app runs with `ADMIN_PASSWORD_PUBLIC=true`, so the
tests read every demo password from `GET /api/v1/meta`, and with `RATE_LIMIT_DISABLED=true`,
because the suite registers far more accounts and signs in far more often than the per-IP limits
for people allow (the API's integration tests cover the limiter).

### Why the browser opens `http://movielib.test:4310`

Browsers treat `localhost` and `127.0.0.1` as secure contexts. The real server is plain HTTP on a
public address, where secure-context-only APIs (`crypto.randomUUID`, the clipboard API, service
workers) do not exist. Chromium is started with `--host-resolver-rules=MAP movielib.test
127.0.0.1`, so the app runs in a non-secure context exactly as in production. Requests made from
Node (the `request` fixture, setup steps) go to `127.0.0.1:4310` directly.

## Run against a running container

```sh
E2E_BASE_URL=http://<host-ip>:4100 pnpm e2e
```

Nothing is started and nothing is built. Use the machine's IP address, not `localhost` (see
above). Then:

- the specs that steer the AI stub are skipped ("Needs the local AI stub ...");
- the demo reset spec is skipped unless `E2E_ALLOW_RESET=true` (it wipes data);
- the admin password comes from `GET /meta` when the container publishes it
  (`ADMIN_PASSWORD_PUBLIC=true`), otherwise set `E2E_ADMIN_PASSWORD`;
- start the container with `RATE_LIMIT_DISABLED=true`: with the limiter on, the registration limit
  (3 an hour per IP) fails the specs that create throwaway members.

## The AI stub

`e2e/support/ai-stub.mjs` implements `POST /api/structured` like the real endpoint: it checks the
Bearer key (401) and the body (`prompt`, `system`, `schema`, `model`, `timeoutMs`; 400), and
answers `{ structured, durationMs, model }`, where `structured` is built from the JSON Schema the
API sent (a plain keyword search for the sentence) and checked against it.

Tests steer the next answer through `POST /__control` (fixture `aiStub`):

```ts
await aiStub.nextAnswer({ mode: 'unavailable' }); // 502
await aiStub.nextAnswer({ mode: 'rate_limited', retryAfter: 2 }); // 429 + Retry-After
await aiStub.nextAnswer({ mode: 'normal', structured: { genres: ['drama'] } });
```

Modes: `normal`, `slow` (`delayMs`), `rate_limited`, `unavailable` (502), `timeout` (504),
`malformed` (200 with a body that is not JSON). Only the next call is affected. `GET /__control`
reports the calls received and a description of the last one (never its prompt or key). The stub
logs one line per call: path, status, mode and duration, nothing secret.

The API allows 6 AI calls a minute for the whole server, so `aiStub.waitForRoom(n)` waits until
`n` more calls fit. Every test that steers the stub lives in `e2e/ai/ai-search.spec.ts` and runs
in order there, because the next answer is shared.

## Writing tests

- Import `test` and `expect` from `e2e/support/fixtures.ts`. Fixtures: `api` (anonymous),
  `apiAs(role)`, `newMember(label)` (a throwaway registered member), `pageIssues` (console errors,
  uncaught errors, failed or 4xx/5xx requests of the app; call `pageIssues.expectNone()`),
  `aiStub`, and `expectNoSeriousA11yViolations(page)` (axe, WCAG 2.2 A/AA, fails on serious and
  critical).
- Signed-in pages: `test.use({ storageState: storageStatePath('member') })`; the `setup` project
  signs each demo role in once per run.
- Requests to any other origin are blocked, so posters fall back to the generated ones.
- Tests are independent: create what you need with unique names (`uniqueSuffix()`) and clean up.
  Do not change the demo accounts' passwords or roles. The demo reset route is only used by
  `e2e/reset-demo.spec.ts`, which runs alone, after everything else.
- Locators by role and label only; web-first assertions; no fixed waits.

## Debugging

Locally there are no retries; a failure keeps a screenshot under `test-results/`. For a trace:

```sh
pnpm e2e -- --trace on e2e/foundation/shell.spec.ts
pnpm exec playwright show-trace test-results/<test folder>/trace.zip
```

On CI (`CI=true`): one retry, a trace on the first retry and an HTML report
(`pnpm e2e:report` opens `playwright-report/`). `--debug` opens the inspector; `--ui` the UI mode.

## Journeys

Status: **runs** = passes today; **fixme** = written against the pages being built, turned on when
the web features are merged; **known bug** = expected to fail until the bug is fixed (`test.fail`).

| Spec                     | Journey                         | What it proves                                                                                            | Status                   |
| ------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------ |
| foundation/shell         | Shell loads                     | No console errors, no failed requests, landmarks                                                          | runs                     |
| foundation/shell         | Skip link, header navigation    | First Tab stop, focus to main; focus to the new h1                                                        | runs                     |
| foundation/shell         | Theme toggle                    | `aria-pressed`, `html.dark`, survives a reload                                                            | runs                     |
| foundation/shell         | About                           | Credits and the version from `/meta`                                                                      | runs                     |
| foundation/shell         | Not found, deep link            | SPA 404 page; direct load of `/movies/:id`; API 404 is JSON                                               | runs                     |
| foundation/route-guards  | Guards                          | Anonymous → `/login?next=`; member/editor → 403 page; safe `next`                                         | runs                     |
| foundation/platform      | Health, headers, docs           | `/health`, `/ready`; CSP and headers for HTTP; Swagger UI, no CSP violation                               | runs                     |
| api/member-journey       | Member flow                     | Register → rate → review → watchlist → CSRF → sign out                                                    | runs                     |
| api/editor-journey       | Editor flow                     | Create, edit, validation error, soft delete, admin restore, audit rows                                    | runs                     |
| api/catalog              | Search, filters, pagination     | Results match filters and `total`; keyset walk of 3 pages per sort                                        | runs                     |
| ai/ai-search             | AI through the stub             | Happy path + cache; 502 → `ai_unavailable`; per-user 429; upstream 429 → `ai_busy` + pause; anonymous 401 | runs                     |
| ai/ai-search             | Ask AI (UI)                     | Chips in the URL, no re-call on reload; fallback message                                                  | fixme                    |
| journeys/browse          | Infinite scroll                 | "Load more" button and observer; scroll restored on Back                                                  | fixme                    |
| journeys/search-filters  | Search and filters              | URL is the state; chips; Back undoes one filter; sort                                                     | fixme                    |
| journeys/movie-detail    | Detail, rate, watchlist, review | Detail content; optimistic rating; watchlist page; review CRUD                                            | fixme                    |
| journeys/auth            | Sign in, register               | Demo button + `next`; wrong password; registration with the HTTP notice                                   | fixme                    |
| journeys/editor          | Movie form                      | People picker create-on-the-fly, server error on a field; delete + undo                                   | fixme                    |
| journeys/staff           | Moderation, admin               | Hide/show a review; role change + audit entry; stats with data table                                      | fixme                    |
| journeys/mobile-keyboard | 375 px                          | Menu sheet (runs); browse + filters sheet + detail (fixme)                                                | runs / fixme             |
| journeys/mobile-keyboard | Keyboard only                   | Browse → detail → rate without a mouse                                                                    | fixme                    |
| journeys/a11y            | axe, both themes                | Foundation pages (runs); feature pages (fixme); 403 page signed in (known bug)                            | runs / fixme / known bug |
| reset-demo               | Demo reset                      | Admin only; catalog restored, added data and other sessions gone, audited                                 | runs                     |
