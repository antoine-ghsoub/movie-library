// minRating compares the rating every response shows (one decimal), not the full-precision mean:
// a film listed as 7 must be kept by minRating=7 even when its mean is 6.96.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../src/db/database.service.js';
import { buildFilterConditions } from '../../src/modules/movies/movie-list-sql.js';
import { roundRatingAvg } from '../../src/modules/ratings/rating-aggregate.js';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createUser, type CreatedMovie } from '../helpers/factories.js';

describe('GET /movies minRating', () => {
  let t: TestApp;

  /** Title and displayed rating of every movie matching the query, by title; the total too. */
  async function find(query: Record<string, number>) {
    const response = await anonymous(t)
      .get('/api/v1/movies')
      .query({ limit: 60, sort: 'title', ...query })
      .expect(200);
    const items = response.body.items as Array<{ title: string; ratingAvg: number }>;
    expect(response.body.total).toBe(items.length);
    return items.map(({ title, ratingAvg }) => [title, ratingAvg]);
  }

  beforeAll(async () => {
    t = await createTestApp();
    const raters = Array.from({ length: 50 }, () => createUser(t.db));
    /** Rates the movie with the given scores, one rater each. */
    const rate = (movie: CreatedMovie, scores: number[]) =>
      scores.forEach((score, index) =>
        createRating(t.db, { movieId: movie.id, userId: raters[index]!.id, score }),
      );
    const scores = (count: number, score: number, rest: number[] = []) => [
      ...Array.from({ length: count }, () => score),
      ...rest,
    ];

    // 174 / 25 = 6.96, shown as 7.
    rate(createMovie(t.db, { title: 'A Mean of 6.96' }), scores(24, 7, [6]));
    // 347 / 50 = 6.94, shown as 6.9.
    rate(createMovie(t.db, { title: 'B Mean of 6.94' }), scores(47, 7, [6, 6, 6]));
    // 179 / 20 = 8.95, shown as 9 (SQLite's round(8.95, 1) gives 8.9).
    rate(createMovie(t.db, { title: 'C Mean of 8.95' }), scores(19, 9, [8]));
    createMovie(t.db, { title: 'D Unrated' });
  });

  afterAll(async () => {
    await t.close();
  });

  it('keeps a film whose mean of 6.96 is shown as 7, and not one shown as 6.9', async () => {
    expect(await find({ minRating: 7 })).toEqual([
      ['A Mean of 6.96', 7],
      ['C Mean of 8.95', 9],
    ]);
  });

  it('keeps a film shown as 9 at minRating=9 although its mean is 8.95', async () => {
    expect(await find({ minRating: 9 })).toEqual([['C Mean of 8.95', 9]]);
    expect(await find({ minRating: 9.1 })).toEqual([]);
  });

  it('compares the displayed value with a minRating that has decimals', async () => {
    expect(await find({ minRating: 6.9 })).toEqual([
      ['A Mean of 6.96', 7],
      ['B Mean of 6.94', 6.9],
      ['C Mean of 8.95', 9],
    ]);
    expect(await find({ minRating: 6.95 })).toEqual([
      ['A Mean of 6.96', 7],
      ['C Mean of 8.95', 9],
    ]);
  });

  it('agrees with roundRatingAvg for every mean of up to 60 ratings', () => {
    const sqlite = t.app.get(DatabaseService).sqlite;
    const filterFor = (minRating: number) =>
      buildFilterConditions({ match: null, genres: [], minRating });
    // The SQL text is the same for every minRating; only the parameter changes.
    const { sql } = filterFor(1);
    const statement = sqlite
      .prepare(
        'SELECT COUNT(*) AS kept FROM ' +
          `(SELECT ? AS rating_avg, 1 AS rating_count, NULL AS deleted_at) m WHERE ${sql}`,
      )
      .pluck();

    const disagreements: string[] = [];
    for (let count = 1; count <= 60; count++) {
      for (let sum = count; sum <= 10 * count; sum++) {
        const mean = sum / count;
        const shown = roundRatingAvg(mean);
        for (const minRating of [shown, roundRatingAvg(shown + 0.1)]) {
          const kept = statement.get(mean, ...filterFor(minRating).params) === 1;
          if (kept !== shown >= minRating) {
            disagreements.push(`${sum}/${count} shown ${shown}, minRating ${minRating}`);
          }
        }
      }
    }
    expect(disagreements).toEqual([]);
  });
});
