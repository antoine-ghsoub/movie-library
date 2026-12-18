// Checks that the shared test helpers do what test/helpers/README.md promises.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordService } from '../../src/common/auth/password.service.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { movieCredits, movieGenres, movies } from '../../src/db/schema.js';
import { anonymous, loginAs } from './agents.js';
import { createTestApp, type TestApp } from './create-test-app.js';
import { createMovie, createRating, createReview, createUser, TEST_PASSWORD } from './factories.js';

describe('test helpers', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('gives every app its own temporary database', async () => {
    const other = await createTestApp();
    try {
      expect(other.app.get(DatabaseService).filePath).not.toBe(t.app.get(DatabaseService).filePath);
    } finally {
      await other.close();
    }
  });

  it('createUser stores a hash of TEST_PASSWORD that PasswordService verifies', async () => {
    const user = createUser(t.db, { email: 'Mixed.Case@Test.Local', role: 'admin' });

    expect(user).toMatchObject({ email: 'mixed.case@test.local', role: 'admin', disabledAt: null });
    await expect(t.app.get(PasswordService).verify(user.passwordHash, TEST_PASSWORD)).resolves.toBe(
      true,
    );
  });

  it('createMovie links genres and credits, reuses people by name, and feeds search', () => {
    const first = createMovie(t.db, {
      title: 'Dune',
      genres: ['science-fiction', 'adventure'],
      directors: ['Denis Villeneuve'],
      cast: ['Timothée Chalamet', 'Zendaya'],
    });
    const second = createMovie(t.db, { directors: ['Denis Villeneuve'] });

    expect(first.peopleText).toBe('Denis Villeneuve Timothée Chalamet Zendaya');
    expect(second.directors[0]?.id).toBe(first.directors[0]?.id);
    expect(
      t.db.select().from(movieGenres).where(eq(movieGenres.movieId, first.id)).all(),
    ).toHaveLength(2);
    expect(
      t.db.select().from(movieCredits).where(eq(movieCredits.movieId, first.id)).all(),
    ).toHaveLength(3);

    const hits = t.app
      .get(DatabaseService)
      .sqlite.prepare('SELECT rowid AS id FROM movies_fts WHERE movies_fts MATCH ?')
      .all('"timothee"');
    expect(hits).toEqual([{ id: first.id }]);
  });

  it('createRating keeps the movie aggregates in step', () => {
    const movie = createMovie(t.db);
    const [ann, bob] = [createUser(t.db), createUser(t.db)];

    createRating(t.db, { movieId: movie.id, userId: ann.id, score: 6 });
    createRating(t.db, { movieId: movie.id, userId: bob.id, score: 9 });
    createRating(t.db, { movieId: movie.id, userId: ann.id, score: 8 }); // replaces 6

    const row = t.db.select().from(movies).where(eq(movies.id, movie.id)).get();
    expect(row).toMatchObject({ ratingCount: 2, ratingAvg: 8.5 });
  });

  it('createReview defaults to a visible review', () => {
    const review = createReview(t.db, {
      movieId: createMovie(t.db).id,
      userId: createUser(t.db).id,
    });

    expect(review).toMatchObject({ status: 'visible', body: expect.any(String) });
  });

  it('loginAs and anonymous agents send the session cookie and the CSRF header', async () => {
    // A member-only route: 204 means the request passed the session, CSRF and role guards.
    const movie = createMovie(t.db);
    await loginAs(t, 'member').put(`/api/v1/me/watchlist/${movie.id}`).expect(204);
    await anonymous(t).put(`/api/v1/me/watchlist/${movie.id}`).expect(401);
    await loginAs(t, createUser(t.db, { role: 'member' }))
      .get('/api/v1/admin/stats')
      .expect(403);
  });
});
