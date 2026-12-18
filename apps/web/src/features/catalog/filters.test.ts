import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/api/queries';
import {
  countActiveFilters,
  DEFAULT_FILTERS,
  effectiveSort,
  filtersToQueryKey,
  fromMovieFilters,
  getFilterChips,
  parseFilters,
  serializeFilters,
  sortOptionsFor,
  toMovieListQuery,
  type CatalogFilters,
} from '@/features/catalog/filters';

describe('parseFilters', () => {
  it('returns the defaults for an empty query string', () => {
    expect(parseFilters('')).toStrictEqual(DEFAULT_FILTERS);
  });

  it('reads every parameter', () => {
    const filters = parseFilters(
      'q=alien&genre=science-fiction&genre=horror&yearFrom=1970&yearTo=1989&runtimeMin=90' +
        '&runtimeMax=130&minRating=7.5&language=English&person=42&sort=-rating',
    );

    expect(filters).toStrictEqual({
      q: 'alien',
      genre: ['horror', 'science-fiction'],
      yearFrom: 1970,
      yearTo: 1989,
      runtimeMin: 90,
      runtimeMax: 130,
      minRating: 7.5,
      language: 'English',
      person: 42,
      sort: '-rating',
    });
  });

  it('accepts URLSearchParams as well as a string', () => {
    expect(parseFilters(new URLSearchParams({ q: 'heat' })).q).toBe('heat');
  });

  it('deduplicates and lowercases genres, in the API order', () => {
    expect(parseFilters('genre=War&genre=comedy&genre=war').genre).toEqual(['comedy', 'war']);
  });

  it('swaps a reversed range instead of dropping it', () => {
    const filters = parseFilters('yearFrom=2000&yearTo=1990&runtimeMin=150&runtimeMax=90');
    expect(filters).toMatchObject({
      yearFrom: 1990,
      yearTo: 2000,
      runtimeMin: 90,
      runtimeMax: 150,
    });
  });

  it('keeps the first value of a repeated scalar parameter', () => {
    expect(parseFilters('yearFrom=1980&yearFrom=1990').yearFrom).toBe(1980);
  });

  it('shortens a very long search instead of dropping it', () => {
    expect(parseFilters(`q=${'x'.repeat(300)}`).q).toHaveLength(200);
  });

  it.each([
    ['non-numeric year', 'yearFrom=nineteen-ninety'],
    ['fractional year', 'yearFrom=1990.5'],
    ['year in exponent form', 'yearFrom=2e3'],
    ['year before cinema', 'yearFrom=1887'],
    ['negative runtime', 'runtimeMin=-5'],
    ['zero rating', 'minRating=0'],
    ['rating that rounds to zero', 'minRating=0.04'],
    ['rating above 10', 'minRating=11'],
    ['rating that is not a number', 'minRating=NaN'],
    ['unknown sort', 'sort=random'],
    ['language longer than 40 characters', `language=${'a'.repeat(41)}`],
    ['person that is not a number', 'person=p-17'],
    ['person zero', 'person=0'],
    ['person with spaces', 'person=4%202'],
    ['genre the API does not know', 'genre=film-noir'],
    ['genre with symbols', 'genre=%3Cscript%3E'],
    ['empty values', 'yearFrom=&sort=&language=&person='],
  ])('drops a %s', (_name, query) => {
    expect(parseFilters(query)).toStrictEqual(DEFAULT_FILTERS);
  });

  it('keeps valid values next to invalid ones', () => {
    expect(parseFilters('yearFrom=abc&yearTo=1999&genre=drama&genre=!!')).toStrictEqual({
      ...DEFAULT_FILTERS,
      yearTo: 1999,
      genre: ['drama'],
    });
  });

  it('never throws on hostile input', () => {
    const garbage = [
      '%E0%A4%A',
      'genre[]=x&genre[$gt]=1',
      '__proto__[polluted]=1',
      'constructor=1&prototype=2',
      `q=${'x'.repeat(10_000)}`,
      'minRating=1e400',
      'person=99999999999999999999',
      '&&&===&',
    ];
    for (const query of garbage) {
      expect(() => parseFilters(query)).not.toThrow();
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rounds the minimum rating to one decimal', () => {
    expect(parseFilters('minRating=7.25').minRating).toBe(7.3);
  });
});

describe('sort', () => {
  it('leaves out the default order for the search', () => {
    expect(parseFilters('sort=popular').sort).toBeUndefined();
    expect(parseFilters('q=heat&sort=relevance').sort).toBeUndefined();
  });

  it('keeps an order chosen against the default', () => {
    expect(parseFilters('q=heat&sort=popular').sort).toBe('popular');
    expect(parseFilters('sort=title').sort).toBe('title');
  });

  it('drops relevance without search text, which the API refuses', () => {
    expect(parseFilters('sort=relevance').sort).toBeUndefined();
  });

  it('follows the search when the order was the default', () => {
    const searching = parseFilters('q=alien');
    expect(effectiveSort(searching)).toBe('relevance');

    const cleared = parseFilters(serializeFilters({ ...searching, q: '' }));
    expect(effectiveSort(cleared)).toBe('popular');
    expect(serializeFilters(cleared).toString()).toBe('');

    expect(effectiveSort(parseFilters(serializeFilters({ ...cleared, q: 'heat' })))).toBe(
      'relevance',
    );
  });

  it('offers relevance only with search text', () => {
    expect(sortOptionsFor('')).not.toContain('relevance');
    expect(sortOptionsFor('heat')).toContain('relevance');
  });
});

describe('serializeFilters', () => {
  it('leaves defaults out', () => {
    expect(serializeFilters(DEFAULT_FILTERS).toString()).toBe('');
    expect(serializeFilters({ sort: 'popular', q: '', genre: [] }).toString()).toBe('');
    expect(serializeFilters({ q: 'heat', sort: 'relevance' }).toString()).toBe('q=heat');
  });

  it('writes keys in a stable order whatever the input order', () => {
    const a = serializeFilters({ sort: 'title', genre: ['drama'], q: 'love', yearFrom: 1990 });
    const b = serializeFilters({ yearFrom: 1990, q: 'love', sort: 'title', genre: ['drama'] });
    expect(a.toString()).toBe('q=love&genre=drama&yearFrom=1990&sort=title');
    expect(b.toString()).toBe(a.toString());
  });

  it('normalizes what it writes', () => {
    expect(serializeFilters({ genre: ['war', 'drama', 'drama'], yearFrom: 1066 }).toString()).toBe(
      'genre=drama&genre=war',
    );
  });

  it('round-trips through parseFilters', () => {
    const filters: CatalogFilters = {
      q: 'the thing',
      genre: ['horror', 'science-fiction'],
      yearFrom: 1980,
      yearTo: 1989,
      runtimeMin: 80,
      runtimeMax: 120,
      minRating: 6.5,
      language: 'English',
      person: 17,
      sort: '-year',
    };
    expect(parseFilters(serializeFilters(filters))).toStrictEqual(filters);
  });

  it('is stable when parsed and written again', () => {
    const query = 'sort=-rating&genre=war&q=apocalypse&genre=drama&yearTo=1979';
    const once = serializeFilters(parseFilters(query)).toString();
    expect(serializeFilters(parseFilters(once)).toString()).toBe(once);
  });
});

describe('toMovieListQuery', () => {
  it('sends only what is set, with the API names', () => {
    expect(toMovieListQuery(parseFilters('genre=war&genre=drama&person=31'))).toStrictEqual({
      genre: ['drama', 'war'],
      person: 31,
    });
    expect(toMovieListQuery(DEFAULT_FILTERS)).toStrictEqual({});
  });

  it('never sends the default sort, empty search or relevance without search', () => {
    expect(toMovieListQuery({ q: '', sort: 'relevance' })).toStrictEqual({});
    expect(toMovieListQuery({ q: 'heat', sort: 'relevance' })).toStrictEqual({ q: 'heat' });
    expect(toMovieListQuery({ q: 'heat', sort: 'popular' })).toStrictEqual({
      q: 'heat',
      sort: 'popular',
    });
  });

  it('adds the page cursor and size', () => {
    expect(toMovieListQuery({ sort: 'title' }, { cursor: 'abc', limit: 24 })).toStrictEqual({
      sort: 'title',
      cursor: 'abc',
      limit: 24,
    });
  });
});

describe('fromMovieFilters', () => {
  it('validates filters from the AI like a URL', () => {
    expect(
      fromMovieFilters({
        genre: ['science-fiction'],
        yearFrom: 1999,
        yearTo: 1990,
        runtimeMax: 120,
        sort: 'relevance',
      }),
    ).toStrictEqual({
      q: '',
      genre: ['science-fiction'],
      yearFrom: 1990,
      yearTo: 1999,
      runtimeMax: 120,
    });
  });
});

describe('filtersToQueryKey', () => {
  it('gives equal filters the same key', () => {
    expect(filtersToQueryKey({ genre: ['war', 'drama'] })).toEqual(
      filtersToQueryKey({ genre: ['drama', 'war'], sort: 'popular' }),
    );
    expect(filtersToQueryKey({ q: 'x' })).toEqual(queryKeys.movies.list('q=x'));
    expect(filtersToQueryKey({ q: 'x' })).toEqual(['movies', 'list', 'q=x']);
  });
});

describe('countActiveFilters', () => {
  it('counts genres one by one and each range once, but not search or sort', () => {
    const filters = parseFilters(
      'q=x&sort=title&genre=drama&genre=war&yearFrom=1990&yearTo=1999&runtimeMax=90&minRating=7' +
        '&language=French&person=3',
    );
    expect(countActiveFilters(filters)).toBe(7);
    expect(countActiveFilters(DEFAULT_FILTERS)).toBe(0);
  });
});

describe('getFilterChips', () => {
  it('labels each active filter and knows how to remove it', () => {
    const filters = parseFilters(
      'genre=drama&yearFrom=1990&yearTo=1999&runtimeMin=90&minRating=7&language=French&person=3',
    );
    const chips = getFilterChips(filters, {
      genreName: (slug) => (slug === 'drama' ? 'Drama' : undefined),
      personName: (id) => (id === 3 ? 'Agnès Varda' : undefined),
    });

    expect(chips.map((chip) => chip.label)).toEqual([
      'Drama',
      '1990–1999',
      'From 90 min',
      'Rated 7+',
      'French',
      'With Agnès Varda',
    ]);

    const withoutYears = chips.find((chip) => chip.id === 'year')?.without;
    expect(serializeFilters(withoutYears ?? DEFAULT_FILTERS).toString()).toBe(
      'genre=drama&runtimeMin=90&minRating=7&language=French&person=3',
    );
  });

  it('falls back to the raw value without a lookup', () => {
    const chips = getFilterChips(parseFilters('genre=war&yearTo=1950&person=31'));
    expect(chips.map((chip) => chip.label)).toEqual(['war', 'Up to 1950', 'With person 31']);
  });
});
