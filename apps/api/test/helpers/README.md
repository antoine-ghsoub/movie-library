# API test helpers

Integration tests boot the real Nest application (all modules, the global guards, pipes and
filter) on a fresh SQLite database in a temporary directory, then call it over HTTP with
supertest. They are fast enough to write many: one app per `describe`, shared by its tests.

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie } from '../helpers/factories.js';

describe('watchlist', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  it('adds a movie', async () => {
    const movie = createMovie(t.db, { title: 'Arrival', genres: ['science-fiction'] });
    await loginAs(t, 'member').put(`/api/v1/me/watchlist/${movie.id}`).expect(204);
    await anonymous(t).put(`/api/v1/me/watchlist/${movie.id}`).expect(401);
  });
});
```

## `createTestApp(options?)` — `create-test-app.ts`

Returns a `TestApp`:

| Field     | What it is                                                                |
| --------- | ------------------------------------------------------------------------- |
| `app`     | the initialised `INestApplication` (`t.app.get(SomeService)` works)       |
| `http`    | the Node HTTP server, for `request(t.http)`                               |
| `db`      | the Drizzle database, migrated and holding the 18 genres, nothing else    |
| `config`  | the `AppConfig` the app runs with                                         |
| `close()` | closes the app and deletes the temporary directory: call it in `afterAll` |

Options:

- `env`: environment variables layered over the test defaults (`NODE_ENV=test`,
  `RATE_LIMIT_DISABLED=true`, a temporary `DATA_DIR`). For example
  `{ RATE_LIMIT_DISABLED: 'false' }` to test throttling, `{ REGISTRATION_ENABLED: 'false' }`,
  `{ COOKIE_SECURE: 'true' }` (the cookie is then called `__Host-sid`).
- `imports`: extra modules, such as a test-only controller (see `test/common/probe.module.ts`).

Password hashing uses cheap argon2id parameters (`TEST_HASH_OPTIONS`) so that login tests take
milliseconds; hashes made with the production parameters still verify.

Tests share nothing: every `createTestApp()` gets its own database, so test files run in
parallel safely. Inside one app, data accumulates across tests; make each test create the rows it
needs instead of relying on counts from earlier tests, or open a separate app.

## Agents — `agents.ts`

Both return a supertest agent that already sends `X-Requested-With: XMLHttpRequest`, so `POST`,
`PUT`, `PATCH` and `DELETE` pass the CSRF check.

- `loginAs(t, role)` creates a new user with that role (`'member' | 'editor' | 'admin'`) and a
  session for it, and sends the session cookie. `loginAs(t, user)` does the same for an existing
  `UserRow` (from `createUser`). It does not go through `POST /auth/login`, so it works before
  the auth module is implemented and is not rate limited.
- `anonymous(t)` sends no cookie.

To test the CSRF check itself, use a plain `request(t.http)`, which sends no header.

## Factories — `factories.ts`

All factories write straight to the database, are synchronous, and return the inserted row. Every
field has a unique default (`user3@test.local`, `Test Movie 7`...), so override only what the test is
about.

- `createUser(db, { role?, email?, displayName?, password?, isDemo?, disabled? })` →
  `UserRow`. The password defaults to `TEST_PASSWORD`.
- `createMovie(db, { ...any movies column, genres?, directors?, cast? })` → `CreatedMovie`
  (the `MovieRow` plus `genreSlugs`, `directors` and `cast` as `PersonRow[]`). `directors` and
  `cast` are names; a person with the same name is reused. `people_text` is filled in, so the
  movie is searchable. Defaults: one genre (`drama`), one director, no cast.
- `createReview(db, { movieId, userId, body?, status? })` → `ReviewRow` (status `visible`).
- `createRating(db, { movieId, userId, score })` → `RatingRow`. Replaces the user's previous
  rating and recomputes `movies.rating_avg` and `rating_count`, as the ratings module will.

## Conventions

- Put feature tests in `apps/api/test/<feature>/*.test.ts`; unit tests of pure code next to the
  code (`src/.../*.test.ts`).
- Assert the problem body for errors: `expect(res.body).toMatchObject({ status: 409 })`, and
  `res.body.errors` for validation (`[{ path: 'directors.0.name', message: '...' }]`).
- Do not mock the database. If a test needs a time, pass `now` to the service rather than faking
  timers globally.
- These helpers are shared by every feature: extend them in a backwards-compatible way, or ask.
