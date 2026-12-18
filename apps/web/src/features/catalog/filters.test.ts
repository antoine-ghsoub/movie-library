import { describe, expect, it } from 'vitest';
import {
  countActiveFilters,
  DEFAULT_FILTERS,
  filtersToQueryKey,
  getFilterChips,
  parseFilters,
  serializeFilters,
  type CatalogFilters,
} from '@/features/catalog/filters';

describe('parseFilters', () => {
  it('returns the defaults for an empty query string', () => {
    expect(parseFilters('')).toStrictEqual(DEFAULT_FILTERS);
  });

  it('reads every parameter', () => {
    const filters = parseFilters(
      'q=alien&genre=sci-fi&genre=horror&yearFrom=1970&yearTo=1989&runtimeMin=90&runtimeMax=130' +
        '&minRating=7.5&language=en&person=42&sort=-rating',
    );

    expect(filters).toStrictEqual({
      q: 'alien',
      genre: ['horror', 'sci-fi'],
      yearFrom: 1970,
      yearTo: 1989,
      runtimeMin: 90,
      runtimeMax: 130,
      minRating: 7.5,
      language: 'en',
      person: '42',
      sort: '-rating',
    });
  });

  it('accepts URLSearchParams as well as a string', () => {
    expect(parseFilters(new URLSearchParams({ q: 'heat' })).q).toBe('heat');
  });

  it('deduplicates, lowercases and sorts genres', () => {
    expect(parseFilters('genre=Drama&genre=comedy&genre=drama').genre).toEqual(['comedy', 'drama']);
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

  it('falls back to the default sort for relevance without a search', () => {
    expect(parseFilters('sort=relevance').sort).toBe('popular');
    expect(parseFilters('q=heat&sort=relevance').sort).toBe('relevance');
  });

  it('keeps the first value of a repeated scalar parameter', () => {
    expect(parseFilters('yearFrom=1980&yearFrom=1990').yearFrom).toBe(1980);
  });

  it.each([
    ['non-numeric year', 'yearFrom=nineteen-ninety'],
    ['fractional year', 'yearFrom=1990.5'],
    ['year out of range', 'yearFrom=1066'],
    ['negative runtime', 'runtimeMin=-5'],
    ['zero rating', 'minRating=0'],
    ['rating above 10', 'minRating=11'],
    ['rating that is not a number', 'minRating=NaN'],
    ['unknown sort', 'sort=random'],
    ['language with symbols', 'language=en;drop'],
    ['person with spaces', 'person=a%20b'],
    ['genre with symbols', 'genre=%3Cscript%3E'],
    ['empty values', 'yearFrom=&sort=&language='],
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

describe('serializeFilters', () => {
  it('leaves defaults out', () => {
    expect(serializeFilters(DEFAULT_FILTERS).toString()).toBe('');
    expect(serializeFilters({ sort: 'popular', q: '', genre: [] }).toString()).toBe('');
  });

  it('writes keys in a stable order whatever the input order', () => {
    const a = serializeFilters({ sort: 'title', genre: ['drama'], q: 'love', yearFrom: 1990 });
    const b = serializeFilters({ yearFrom: 1990, q: 'love', sort: 'title', genre: ['drama'] });
    expect(a.toString()).toBe('q=love&genre=drama&yearFrom=1990&sort=title');
    expect(b.toString()).toBe(a.toString());
  });

  it('normalizes what it writes', () => {
    expect(serializeFilters({ genre: ['b', 'a', 'a'], yearFrom: 1066 }).toString()).toBe(
      'genre=a&genre=b',
    );
  });

  it('round-trips through parseFilters', () => {
    const filters: CatalogFilters = {
      q: 'the thing',
      genre: ['horror', 'sci-fi'],
      yearFrom: 1980,
      yearTo: 1989,
      runtimeMin: 80,
      runtimeMax: 120,
      minRating: 6.5,
      language: 'en',
      person: 'p-17',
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

describe('filtersToQueryKey', () => {
  it('gives equal filters the same key', () => {
    expect(filtersToQueryKey({ genre: ['b', 'a'] })).toEqual(
      filtersToQueryKey({ genre: ['a', 'b'], sort: 'popular' }),
    );
    expect(filtersToQueryKey({ q: 'x' })).toEqual(['movies', 'list', 'q=x']);
  });
});

describe('countActiveFilters', () => {
  it('counts genres one by one and each range once, but not search or sort', () => {
    const filters = parseFilters(
      'q=x&sort=title&genre=a&genre=b&yearFrom=1990&yearTo=1999&runtimeMax=90&minRating=7&language=fr&person=3',
    );
    expect(countActiveFilters(filters)).toBe(7);
    expect(countActiveFilters(DEFAULT_FILTERS)).toBe(0);
  });
});

describe('getFilterChips', () => {
  it('labels each active filter and knows how to remove it', () => {
    const filters = parseFilters(
      'genre=drama&yearFrom=1990&yearTo=1999&runtimeMin=90&minRating=7&language=fr&person=3',
    );
    const chips = getFilterChips(filters, {
      genreName: (slug) => (slug === 'drama' ? 'Drama' : undefined),
      personName: () => 'Agnès Varda',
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
      'genre=drama&runtimeMin=90&minRating=7&language=fr&person=3',
    );
  });

  it('falls back to the raw value without a lookup', () => {
    const chips = getFilterChips(parseFilters('genre=film-noir&yearTo=1950'));
    expect(chips.map((chip) => chip.label)).toEqual(['film-noir', 'Up to 1950']);
  });
});
