// The parts of a movie that depend on who is asking (inWatchlist, myRating), the detail page's
// counts, and the number of queries a page costs.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../../src/db/database.service.js';
import { watchlistItems, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import {
  createMovie,
  createRating,
  createReview,
  createUser,
  type CreatedMovie,
} from '../helpers/factories.js';

describe('viewer-specific movie fields', () => {
  let t: TestApp;
  let ann: UserRow;
  let bob: UserRow;
  let watched: CreatedMovie;
  let other: CreatedMovie;

  beforeAll(async () => {
    t = await createTestApp();
    [ann, bob] = [createUser(t.db), createUser(t.db)];
    watched = createMovie(t.db, {
      title: 'Watched',
      popularity: 10,
      posterUrl: 'https://upload.wikimedia.org/watched.jpg',
      posterLicense: 'non-free',
      directors: ['Viewer Director'],
      cast: ['Viewer Lead', 'Viewer Support'],
    });
    other = createMovie(t.db, { title: 'Other', popularity: 5 });
    t.db.insert(watchlistItems).values({ userId: ann.id, movieId: watched.id }).run();
    createRating(t.db, { movieId: watched.id, userId: ann.id, score: 8 });
    createRating(t.db, { movieId: watched.id, userId: bob.id, score: 5 });
    createReview(t.db, { movieId: watched.id, userId: ann.id });
    createReview(t.db, { movieId: watched.id, userId: bob.id, status: 'hidden' });
  });

  afterAll(async () => {
    await t.close();
  });

  it('gives an anonymous visitor null for inWatchlist and myRating', async () => {
    const detail = await anonymous(t).get(`/api/v1/movies/${watched.id}`).expect(200);
    const list = await anonymous(t).get('/api/v1/movies').expect(200);

    expect(detail.body).toMatchObject({ inWatchlist: null, myRating: null });
    expect(list.body.items.map((item: { inWatchlist: unknown }) => item.inWatchlist)).toEqual([
      null,
      null,
    ]);
  });

  it("shows a member their own watchlist and rating, and nobody else's", async () => {
    const asAnn = await loginAs(t, ann).get(`/api/v1/movies/${watched.id}`).expect(200);
    const asBob = await loginAs(t, bob).get(`/api/v1/movies/${watched.id}`).expect(200);
    const annList = await loginAs(t, ann).get('/api/v1/movies').expect(200);

    expect(asAnn.body).toMatchObject({ inWatchlist: true, myRating: 8 });
    expect(asBob.body).toMatchObject({ inWatchlist: false, myRating: 5 });
    expect(annList.body.items).toMatchObject([
      { id: watched.id, inWatchlist: true },
      { id: other.id, inWatchlist: false },
    ]);
  });

  it('returns the rating aggregates, visible reviews only, and the credits in order', async () => {
    const response = await anonymous(t).get(`/api/v1/movies/${watched.id}`).expect(200);

    expect(response.body).toMatchObject({
      ratingAvg: 6.5,
      ratingCount: 2,
      reviewCount: 1,
      posterUrl: 'https://upload.wikimedia.org/watched.jpg',
      posterLicense: 'non-free',
      directors: [{ name: 'Viewer Director' }],
      cast: [{ name: 'Viewer Lead' }, { name: 'Viewer Support' }],
    });
  });

  // Ann wrote the visible review, Bob the hidden one.
  const callers = {
    'an anonymous visitor': () => anonymous(t),
    'the author of the visible review': () => loginAs(t, ann),
    'the author of the hidden review': () => loginAs(t, bob),
    'another member': () => loginAs(t, 'member'),
    'an editor': () => loginAs(t, 'editor'),
  };

  it.each([
    ['an anonymous visitor', 1],
    ['the author of the visible review', 1],
    ['the author of the hidden review', 2],
    ['another member', 1],
    ['an editor', 2],
  ] as const)('counts for %s the reviews the review list shows', async (caller, expected) => {
    const agent = callers[caller]();

    const detail = await agent.get(`/api/v1/movies/${watched.id}`).expect(200);
    const list = await agent.get(`/api/v1/movies/${watched.id}/reviews`).expect(200);

    expect(detail.body.reviewCount).toBe(list.body.total);
    expect(detail.body.reviewCount).toBe(expected);
  });

  it('is a 404 for a movie that does not exist, and a 400 for a malformed id', async () => {
    const missing = await anonymous(t).get('/api/v1/movies/999999').expect(404);
    const malformed = await anonymous(t).get('/api/v1/movies/abc').expect(400);

    expect(missing.body).toMatchObject({ status: 404, detail: 'Movie not found' });
    expect(malformed.body.errors).toEqual([
      { path: 'id', message: 'id must be a positive integer' },
    ]);
  });

  it('loads a page with the same number of queries whatever its size (no N+1)', async () => {
    for (let index = 0; index < 12; index++) {
      createMovie(t.db, { genres: ['drama', 'war'], directors: [`N1 Director ${index}`] });
    }
    const sqlite = t.app.get(DatabaseService).sqlite;
    const agent = loginAs(t, ann);

    const statementsFor = async (limit: number) => {
      const prepare = vi.spyOn(sqlite, 'prepare');
      try {
        const response = await agent.get('/api/v1/movies').query({ limit }).expect(200);
        expect(response.body.items).toHaveLength(limit);
        return prepare.mock.calls.length;
      } finally {
        prepare.mockRestore();
      }
    };

    const small = await statementsFor(2);
    const large = await statementsFor(12);

    expect(small).toBeGreaterThan(0);
    expect(large).toBe(small);
  });
});
