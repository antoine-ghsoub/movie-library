import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { GENRES, mapGenreLabel, mapGenres } from './genres.mjs';

describe('mapGenreLabel', () => {
  const cases = {
    'drama film': ['Drama'],
    'science fiction film': ['Science Fiction'],
    'romantic comedy': ['Comedy', 'Romance'],
    'crime thriller film': ['Crime', 'Thriller'],
    'comedy horror film': ['Comedy', 'Horror'],
    'action-adventure film': ['Action', 'Adventure'],
    'musical film': ['Music'],
    'biographical film': ['Drama'],
    'historical film': ['History'],
    'buddy cop film': ['Crime'],
    'Western film': ['Western'],
    'anime film': ['Animation'],
    "children's film": ['Family'],
    'neo-noir': ['Crime', 'Thriller'],
    'time-travel film': ['Science Fiction'],
  };
  for (const [label, expected] of Object.entries(cases)) {
    test(`"${label}"`, () => assert.deepEqual(mapGenreLabel(label), expected));
  }

  test('discards labels that describe form rather than genre', () => {
    for (const label of [
      'flashback film',
      'buddy film',
      'independent film',
      'LGBTQ-related film',
      'epic film',
    ]) {
      assert.deepEqual(mapGenreLabel(label), [], label);
    }
  });

  test('avoids look-alike words', () => {
    assert.deepEqual(mapGenreLabel('live-action/animated film'), []);
    assert.deepEqual(mapGenreLabel('live action'), []);
    assert.deepEqual(mapGenreLabel('planetary romance'), ['Science Fiction']);
    assert.deepEqual(mapGenreLabel('pseudo-documentary'), []);
    assert.deepEqual(mapGenreLabel('military science fiction'), ['Science Fiction']);
    assert.deepEqual(mapGenreLabel('family drama'), ['Drama']);
    assert.deepEqual(mapGenreLabel('space opera'), ['Science Fiction']);
    assert.deepEqual(mapGenreLabel('bromance film'), []);
    assert.deepEqual(mapGenreLabel('ghost film'), [], 'subject labels tag Coco and Twilight too');
    assert.deepEqual(mapGenreLabel('supernatural horror film'), ['Horror']);
  });

  test('only ever returns genres from the fixed list', () => {
    assert.ok(
      mapGenreLabel('romantic science fiction war western').every((genre) =>
        GENRES.includes(genre),
      ),
    );
  });
});

describe('mapGenres', () => {
  test('dedupes and sorts alphabetically', () => {
    assert.deepEqual(
      mapGenres(['romance film', 'drama film', 'romantic drama', 'historical film']),
      ['Drama', 'History', 'Romance'],
    );
  });

  test('adds Animation for films in an animated-film class', () => {
    assert.deepEqual(mapGenres(['comedy film'], { animated: true }), ['Animation', 'Comedy']);
  });

  test('keeps at most four genres, preferring the most supported, then the most specific', () => {
    const labels = [
      'action film',
      'action thriller',
      'adventure film',
      'comedy film',
      'drama film',
      'Western film',
    ];
    // Action has two votes. Of the five single-vote genres the broadest, Comedy and Drama, are dropped.
    assert.deepEqual(mapGenres(labels), ['Action', 'Adventure', 'Thriller', 'Western']);
  });

  test('returns an empty list when nothing maps', () => {
    assert.deepEqual(mapGenres(['buddy film', 'flashback film']), []);
  });
});
