import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { selectMovies } from './select.mjs';

let nextId = 1;
function film({
  year = 2000,
  sitelinks = 50,
  genres = ['Drama'],
  language = 'French',
  directors = [`D${nextId}`],
} = {}) {
  const id = `Q${nextId++}`;
  return {
    id,
    sitelinks,
    year,
    genres,
    languages: [{ id: 'L', name: language }],
    directors: directors.map((director) => ({ id: director, name: director })),
  };
}

// Loose limits so each test exercises one rule at a time.
const options = {
  target: 5,
  decadeQuotas: { 1990: 5, 2000: 5 },
  maxEnglishShare: 1,
  maxPerDirector: 10,
  minPerGenre: 0,
  minYear: 1920,
};

const ids = (films) => films.map((f) => f.id);

describe('selectMovies', () => {
  test('takes the most-linked films and returns them in rank order', () => {
    const films = [film({ sitelinks: 10 }), film({ sitelinks: 90 }), film({ sitelinks: 50 })];
    assert.deepEqual(ids(selectMovies(films, { ...options, target: 2 })), [
      films[1].id,
      films[2].id,
    ]);
  });

  test('caps films per director', () => {
    const films = [1, 2, 3, 4].map((i) => film({ sitelinks: 100 - i, directors: ['Hitchcock'] }));
    const other = film({ sitelinks: 1 });
    const selected = selectMovies([...films, other], { ...options, maxPerDirector: 2 });
    assert.deepEqual(ids(selected), [films[0].id, films[1].id, other.id]);
  });

  test('caps the share of English-language films', () => {
    const english = [1, 2, 3, 4].map((i) => film({ sitelinks: 100 - i, language: 'English' }));
    const french = [1, 2, 3].map((i) => film({ sitelinks: 10 - i }));
    const selected = selectMovies([...english, ...french], {
      ...options,
      target: 5,
      maxEnglishShare: 0.4,
    });
    assert.equal(selected.filter((f) => f.languages[0].name === 'English').length, 2);
    assert.equal(selected.length, 5);
  });

  test('spreads the English allowance over the decades instead of spending it on the best-linked one', () => {
    const recent = [1, 2, 3, 4].map((i) =>
      film({ year: 2005, sitelinks: 100 - i, language: 'English' }),
    );
    const recentForeign = [1, 2].map((i) => film({ year: 2005, sitelinks: 50 - i }));
    const older = [1, 2].map((i) => film({ year: 1995, sitelinks: 10 - i, language: 'English' }));
    const olderForeign = [1, 2].map((i) => film({ year: 1995, sitelinks: 5 - i }));
    const selected = selectMovies([...recent, ...recentForeign, ...older, ...olderForeign], {
      ...options,
      target: 8,
      decadeQuotas: { 1990: 4, 2000: 4 },
      maxEnglishShare: 0.5,
    });
    const englishIn = (year) =>
      selected.filter((f) => f.year === year && f.languages[0].name === 'English').length;
    assert.equal(englishIn(2005), 2);
    assert.equal(englishIn(1995), 2);
    assert.equal(selected.length, 8);
  });

  test('fills decade quotas first, then tops up from any decade', () => {
    const nineties = [1, 2, 3].map((i) => film({ year: 1995, sitelinks: 100 - i }));
    const noughties = [1, 2].map((i) => film({ year: 2005, sitelinks: 10 - i }));
    const quotas = { 1990: 1, 2000: 3 };
    const selected = selectMovies([...nineties, ...noughties], {
      ...options,
      target: 4,
      decadeQuotas: quotas,
    });
    // 1990s quota 1 + both 2000s films = 3; the fourth slot goes to the next-best 1990s film.
    assert.deepEqual(ids(selected), [
      nineties[0].id,
      nineties[1].id,
      noughties[0].id,
      noughties[1].id,
    ]);
  });

  test('guarantees a minimum number of films per genre even when they rank low', () => {
    const dramas = [1, 2, 3, 4, 5].map((i) => film({ sitelinks: 100 - i }));
    const westerns = [1, 2].map((i) => film({ sitelinks: 10 - i, genres: ['Western'] }));
    const selected = selectMovies([...dramas, ...westerns], {
      ...options,
      target: 4,
      minPerGenre: 2,
    });
    assert.equal(selected.filter((f) => f.genres.includes('Western')).length, 2);
    assert.equal(selected.length, 4);
  });

  test('ignores films released before the minimum year', () => {
    const silent = film({ year: 1915, sitelinks: 1000 });
    assert.deepEqual(selectMovies([silent], { ...options, decadeQuotas: { 1910: 5 } }), []);
  });
});
