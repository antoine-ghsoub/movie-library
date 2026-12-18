// POSTERS=generated: the API never hands out a poster URL, so the SPA loads no remote image.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { watchlistItems } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createUser } from '../helpers/factories.js';

describe('POSTERS=generated', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { POSTERS: 'generated' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('returns null for posterUrl and posterLicense in every movie DTO', async () => {
    const movie = createMovie(t.db, {
      posterUrl: 'https://upload.wikimedia.org/poster.jpg',
      posterLicense: 'free',
      directors: ['Poster Person'],
    });
    const member = createUser(t.db);
    t.db.insert(watchlistItems).values({ userId: member.id, movieId: movie.id }).run();
    const personId = movie.directors[0]!.id;

    const list = await anonymous(t).get('/api/v1/movies').expect(200);
    const detail = await anonymous(t).get(`/api/v1/movies/${movie.id}`).expect(200);
    const person = await anonymous(t).get(`/api/v1/people/${personId}`).expect(200);
    const watchlist = await loginAs(t, member).get('/api/v1/me/watchlist').expect(200);

    expect(list.body.items).toMatchObject([{ id: movie.id, posterUrl: null }]);
    expect(detail.body).toMatchObject({ posterUrl: null, posterLicense: null });
    expect(person.body.directed).toMatchObject([{ id: movie.id, posterUrl: null }]);
    expect(watchlist.body.items).toMatchObject([{ id: movie.id, posterUrl: null }]);
  });
});
