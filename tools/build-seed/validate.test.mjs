import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { validateMovie } from './validate.mjs';

function validMovie(overrides = {}) {
  return {
    id: 'Q44578',
    imdbId: 'tt0120338',
    title: 'Titanic',
    year: 1997,
    runtimeMinutes: 194,
    directors: [{ id: 'Q42574', name: 'James Cameron' }],
    cast: [{ id: 'Q38111', name: 'Leonardo DiCaprio' }],
    genres: ['Drama', 'History', 'Romance'],
    languages: ['English'],
    countries: ['United States'],
    overview: 'Titanic is a 1997 American epic romance and disaster film. '.repeat(4).trim(),
    poster: {
      url: 'https://upload.wikimedia.org/wikipedia/en/1/18/Titanic_%281997_film%29_poster.png',
      width: 259,
      height: 386,
      license: 'non-free',
    },
    wikipediaUrl: 'https://en.wikipedia.org/wiki/Titanic_(1997_film)',
    sitelinks: 139,
    ...overrides,
  };
}

describe('validateMovie', () => {
  test('accepts a complete record', () => {
    assert.deepEqual(validateMovie(validMovie(), { maxYear: 2026 }), []);
  });

  test('accepts null runtime and IMDb id, and an empty cast', () => {
    assert.deepEqual(
      validateMovie(validMovie({ runtimeMinutes: null, imdbId: null, cast: [] }), {
        maxYear: 2026,
      }),
      [],
    );
  });

  test('reports each missing required field', () => {
    const problems = validateMovie(
      validMovie({
        title: '',
        year: null,
        directors: [],
        genres: [],
        poster: null,
        overview: 'Too short.',
      }),
      { maxYear: 2026 },
    );
    for (const expected of [
      'no title',
      'no valid year',
      'no director',
      'no mapped genre',
      'no poster',
      'overview too short',
    ]) {
      assert.ok(
        problems.includes(expected),
        `expected "${expected}" in ${JSON.stringify(problems)}`,
      );
    }
  });

  test('rejects landscape posters', () => {
    const poster = { ...validMovie().poster, width: 400, height: 300 };
    assert.deepEqual(validateMovie(validMovie({ poster }), { maxYear: 2026 }), [
      'poster is not portrait (banner or still)',
    ]);
  });

  test('rejects Commons thumbnails at non-standard widths and mislabelled licences', () => {
    const poster = {
      url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/85/P.jpg/354px-P.jpg',
      width: 354,
      height: 500,
      license: 'non-free',
    };
    assert.deepEqual(validateMovie(validMovie({ poster }), { maxYear: 2026 }), [
      'poster license does not match its host',
      'poster thumbnail width is not a standard step',
    ]);
  });

  test('rejects unsorted, unknown or too many genres', () => {
    for (const genres of [
      ['Romance', 'Drama'],
      ['Sport'],
      ['Action', 'Comedy', 'Crime', 'Drama', 'War'],
    ]) {
      assert.deepEqual(
        validateMovie(validMovie({ genres }), { maxYear: 2026 }),
        ['bad genres'],
        genres.join(),
      );
    }
  });

  test('requires the fixed key order', () => {
    const { id, ...rest } = validMovie();
    assert.ok(
      validateMovie({ ...rest, id }, { maxYear: 2026 }).includes('record keys out of order'),
    );
  });
});
