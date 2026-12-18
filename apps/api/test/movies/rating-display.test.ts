// The stored mean keeps full precision; every movie DTO shows it with one decimal.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createUser } from '../helpers/factories.js';

describe('rating display', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('rounds the average to one decimal in the list and on the detail', async () => {
    const movie = createMovie(t.db);
    for (const score of [8, 8, 7]) {
      createRating(t.db, { movieId: movie.id, userId: createUser(t.db).id, score });
    }

    const list = await anonymous(t).get('/api/v1/movies').expect(200);
    const detail = await anonymous(t).get(`/api/v1/movies/${movie.id}`).expect(200);

    // 23 / 3 = 7.666…
    expect(list.body.items).toMatchObject([{ id: movie.id, ratingAvg: 7.7, ratingCount: 3 }]);
    expect(detail.body).toMatchObject({ ratingAvg: 7.7, ratingCount: 3 });
  });
});
