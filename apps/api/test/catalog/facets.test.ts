import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GENRES } from '../../src/common/domain.js';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie } from '../helpers/factories.js';

describe('GET /catalog/facets', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('has every genre at zero and null ranges for an empty catalog', async () => {
    const response = await anonymous(t).get('/api/v1/catalog/facets').expect(200);

    expect(response.body).toEqual({
      genres: [...GENRES]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((genre) => ({ ...genre, count: 0 })),
      languages: [],
      years: { min: null, max: null },
      runtime: { min: null, max: null },
    });
  });

  it('counts the movies that are not deleted', async () => {
    createMovie(t.db, { year: 1979, runtimeMinutes: 117, language: 'English', genres: ['horror'] });
    createMovie(t.db, {
      year: 1986,
      runtimeMinutes: 137,
      language: 'english',
      genres: ['horror', 'action'],
    });
    createMovie(t.db, { year: 2001, runtimeMinutes: null, language: 'French', genres: ['comedy'] });
    createMovie(t.db, { year: 2015, runtimeMinutes: 90, language: null, genres: ['comedy'] });
    createMovie(t.db, {
      year: 1950,
      runtimeMinutes: 300,
      language: 'German',
      genres: ['horror'],
      deletedAt: new Date(),
    });

    const response = await anonymous(t).get('/api/v1/catalog/facets').expect(200);

    const counts = Object.fromEntries(
      response.body.genres.map((genre: { slug: string; count: number }) => [
        genre.slug,
        genre.count,
      ]),
    );
    expect(counts).toMatchObject({ horror: 2, action: 1, comedy: 2, drama: 0, war: 0 });
    expect(response.body.genres).toHaveLength(GENRES.length);
    // Case-insensitive like the filter, most common first; NULL languages are not a facet.
    expect(response.body.languages).toEqual([
      { value: 'English', count: 2 },
      { value: 'French', count: 1 },
    ]);
    expect(response.body.years).toEqual({ min: 1979, max: 2015 });
    expect(response.body.runtime).toEqual({ min: 90, max: 137 });
  });
});
