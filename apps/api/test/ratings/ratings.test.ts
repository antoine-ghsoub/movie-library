import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { movies, ratings } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createUser } from '../helpers/factories.js';

const ratingUrl = (movieId: number) => `/api/v1/movies/${movieId}/rating`;

describe('ratings', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  /** What movies.rating_avg and rating_count hold right now. */
  function storedAggregate(movieId: number) {
    const row = t.db
      .select({ ratingAvg: movies.ratingAvg, ratingCount: movies.ratingCount })
      .from(movies)
      .where(eq(movies.id, movieId))
      .get();
    if (!row) {
      throw new Error(`movie ${movieId} not found`);
    }
    return row;
  }

  /** The same aggregates, computed afresh from the ratings table. */
  function freshAggregate(movieId: number) {
    return t.db
      .select({
        ratingAvg: sql<number>`coalesce(avg(${ratings.score}), 0)`,
        ratingCount: sql<number>`count(*)`,
      })
      .from(ratings)
      .where(eq(ratings.movieId, movieId))
      .get();
  }

  /** Three members signed in as new users. */
  function threeMembers(): [Agent, Agent, Agent] {
    return [loginAs(t, 'member'), loginAs(t, 'member'), loginAs(t, 'member')];
  }

  it('creates, changes and removes ratings, keeping the aggregates in step', async () => {
    const movie = createMovie(t.db);
    const [ana, ben, cleo] = threeMembers();

    let response = await ana.put(ratingUrl(movie.id)).send({ score: 8 }).expect(200);
    expect(response.body).toEqual({ score: 8, ratingAvg: 8, ratingCount: 1 });

    response = await ben.put(ratingUrl(movie.id)).send({ score: 6 }).expect(200);
    expect(response.body).toEqual({ score: 6, ratingAvg: 7, ratingCount: 2 });

    // Changing a rating replaces it: still two ratings.
    response = await ana.put(ratingUrl(movie.id)).send({ score: 10 }).expect(200);
    expect(response.body).toEqual({ score: 10, ratingAvg: 8, ratingCount: 2 });

    response = await cleo.put(ratingUrl(movie.id)).send({ score: 9 }).expect(200);
    expect(response.body).toEqual({ score: 9, ratingAvg: 8.3, ratingCount: 3 });

    response = await ben.delete(ratingUrl(movie.id)).expect(200);
    expect(response.body).toEqual({ ratingAvg: 9.5, ratingCount: 2 });

    expect(storedAggregate(movie.id)).toEqual({ ratingAvg: 9.5, ratingCount: 2 });
  });

  it('stores the full-precision average and rounds it to one decimal in responses', async () => {
    const movie = createMovie(t.db);
    const [ana, ben, cleo] = threeMembers();
    await ana.put(ratingUrl(movie.id)).send({ score: 7 }).expect(200);
    await ben.put(ratingUrl(movie.id)).send({ score: 8 }).expect(200);

    const response = await cleo.put(ratingUrl(movie.id)).send({ score: 8 }).expect(200);

    expect(response.body).toEqual({ score: 8, ratingAvg: 7.7, ratingCount: 3 });
    expect(storedAggregate(movie.id).ratingAvg).toBe(23 / 3);
  });

  it('stores the same aggregates as the createRating factory', async () => {
    const viaFactory = createMovie(t.db);
    const viaApi = createMovie(t.db);
    const scores = [3, 9, 10, 4];

    for (const score of scores) {
      const user = createUser(t.db);
      createRating(t.db, { movieId: viaFactory.id, userId: user.id, score });
      await loginAs(t, user).put(ratingUrl(viaApi.id)).send({ score }).expect(200);
    }

    expect(storedAggregate(viaApi.id)).toEqual(storedAggregate(viaFactory.id));
  });

  it('deletes idempotently, and an unrated movie averages 0', async () => {
    const movie = createMovie(t.db);
    const member = loginAs(t, 'member');
    await member.put(ratingUrl(movie.id)).send({ score: 4 }).expect(200);

    const first = await member.delete(ratingUrl(movie.id)).expect(200);
    const second = await member.delete(ratingUrl(movie.id)).expect(200);

    expect(first.body).toEqual({ ratingAvg: 0, ratingCount: 0 });
    expect(second.body).toEqual({ ratingAvg: 0, ratingCount: 0 });
    expect(storedAggregate(movie.id)).toEqual({ ratingAvg: 0, ratingCount: 0 });
  });

  it('removes only the caller’s rating', async () => {
    const movie = createMovie(t.db);
    const [ana, ben] = threeMembers();
    await ana.put(ratingUrl(movie.id)).send({ score: 2 }).expect(200);

    const response = await ben.delete(ratingUrl(movie.id)).expect(200);

    expect(response.body).toEqual({ ratingAvg: 2, ratingCount: 1 });
  });

  it('accepts the boundary scores 1 and 10', async () => {
    const movie = createMovie(t.db);
    const member = loginAs(t, 'member');

    await member.put(ratingUrl(movie.id)).send({ score: 1 }).expect(200);
    const response = await member.put(ratingUrl(movie.id)).send({ score: 10 }).expect(200);

    expect(response.body).toEqual({ score: 10, ratingAvg: 10, ratingCount: 1 });
  });

  it.each([
    ['0', { score: 0 }],
    ['11', { score: 11 }],
    ['a non-integer', { score: 7.5 }],
    ['a numeric string', { score: '8' }],
    ['null', { score: null }],
    ['a missing score', {}],
  ])('rejects %s with a 400 problem naming the field', async (_label, body) => {
    const movie = createMovie(t.db);

    const response = await loginAs(t, 'member').put(ratingUrl(movie.id)).send(body).expect(400);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({ status: 400 });
    expect(response.body.errors.length).toBeGreaterThan(0);
    expect(response.body.errors.every((error: { path: string }) => error.path === 'score')).toBe(
      true,
    );
    expect(storedAggregate(movie.id)).toEqual({ ratingAvg: 0, ratingCount: 0 });
  });

  it('rejects unknown body fields', async () => {
    const movie = createMovie(t.db);

    const response = await loginAs(t, 'member')
      .put(ratingUrl(movie.id))
      .send({ score: 5, userId: 1 })
      .expect(400);

    expect(response.body.errors).toEqual([
      { path: 'userId', message: 'property userId should not exist' },
    ]);
  });

  it('requires a signed-in user', async () => {
    const movie = createMovie(t.db);

    await anonymous(t).put(ratingUrl(movie.id)).send({ score: 5 }).expect(401);
    await anonymous(t).delete(ratingUrl(movie.id)).expect(401);
  });

  it('answers 404 for unknown and soft-deleted movies, and 400 for a malformed id', async () => {
    const deleted = createMovie(t.db, { deletedAt: new Date() });
    const member = loginAs(t, 'member');

    for (const movieId of [999_999, deleted.id]) {
      const put = await member.put(ratingUrl(movieId)).send({ score: 5 }).expect(404);
      expect(put.body).toMatchObject({ status: 404, detail: 'Movie not found.' });
      await member.delete(ratingUrl(movieId)).expect(404);
    }
    await member.put('/api/v1/movies/abc/rating').send({ score: 5 }).expect(400);
    expect(t.db.select().from(ratings).where(eq(ratings.movieId, deleted.id)).all()).toEqual([]);
  });

  it('does not change the movie’s updated_at', async () => {
    const updatedAt = new Date('2024-05-01T12:00:00.000Z');
    const movie = createMovie(t.db, { updatedAt });
    const member = loginAs(t, 'member');

    await member.put(ratingUrl(movie.id)).send({ score: 6 }).expect(200);
    await member.put(ratingUrl(movie.id)).send({ score: 7 }).expect(200);
    await member.delete(ratingUrl(movie.id)).expect(200);

    const row = t.db.select().from(movies).where(eq(movies.id, movie.id)).get();
    expect(row?.updatedAt).toEqual(updatedAt);
  });

  it('keeps the stored aggregates equal to a fresh aggregate over a random sequence of changes', async () => {
    // Park-Miller "minimal standard" generator: deterministic, so a failure is reproducible.
    let seed = 20261218;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;

    const films = [createMovie(t.db), createMovie(t.db), createMovie(t.db)];
    const voters = [...threeMembers(), ...threeMembers()];

    for (let step = 0; step < 90; step++) {
      const movie = pick(films);
      const voter = pick(voters);
      const response =
        random() < 0.7
          ? await voter
              .put(ratingUrl(movie.id))
              .send({ score: 1 + Math.floor(random() * 10) })
              .expect(200)
          : await voter.delete(ratingUrl(movie.id)).expect(200);

      const stored = storedAggregate(movie.id);
      expect(stored).toEqual(freshAggregate(movie.id));
      expect(response.body).toMatchObject({
        ratingAvg: Math.round(stored.ratingAvg * 10) / 10,
        ratingCount: stored.ratingCount,
      });
    }

    for (const movie of films) {
      expect(storedAggregate(movie.id)).toEqual(freshAggregate(movie.id));
    }
  });
});
