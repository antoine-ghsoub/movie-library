import { queryKeys } from '@/api/queries';
import {
  GENRE_SLUGS,
  MOVIE_SORTS,
  type GenreSlug,
  type MovieFilters,
  type MovieListQuery,
  type MovieSort,
} from '@/api/types';

/**
 * Catalog search, filter and sort state, kept in the URL so that Back undoes a change and a
 * shared link reproduces the view. The parameter names and value rules are the API's
 * (GET /api/v1/movies), so the same values can be sent to the server.
 *
 * Parsing never throws: a value that is malformed or out of range is dropped (treated as not
 * set) instead of breaking the page, because anyone can type a URL. Whatever survives parsing
 * is valid for the API, which answers 400 to anything else.
 */

export const SORT_OPTIONS = MOVIE_SORTS;
export type SortOption = MovieSort;

export const SORT_LABELS: Record<SortOption, string> = {
  popular: 'Most popular',
  relevance: 'Best match',
  title: 'Title (A–Z)',
  year: 'Oldest first',
  '-year': 'Newest first',
  '-rating': 'Highest rated',
  '-created': 'Recently added',
};

/**
 * The order the API uses when `sort` is not given: best match for a text search, most popular
 * otherwise. The URL and the request leave `sort` out when it equals this.
 */
export function defaultSortFor(q: string): SortOption {
  return q ? 'relevance' : 'popular';
}

/** The order in effect: the chosen sort, or the default for the current search. */
export function effectiveSort(filters: Pick<CatalogFilters, 'q' | 'sort'>): SortOption {
  return filters.sort ?? defaultSortFor(filters.q);
}

/** Sorts that make sense for the current search; `relevance` needs search text. */
export function sortOptionsFor(q: string): readonly SortOption[] {
  return q ? SORT_OPTIONS : SORT_OPTIONS.filter((sort) => sort !== 'relevance');
}

/** The API's limits for filter values (a filter year may lie beyond any movie's year). */
export const YEAR_RANGE = { min: 1888, max: 2100 } as const;
export const RUNTIME_RANGE = { min: 1, max: 1000 } as const;
const MAX_QUERY_LENGTH = 200;
const MAX_LANGUAGE_LENGTH = 40;

export interface CatalogFilters {
  /** Free-text search; '' when there is none. */
  q: string;
  /** Genre slugs, deduplicated and in a fixed order so equal filters always look the same. */
  genre: GenreSlug[];
  yearFrom?: number;
  yearTo?: number;
  /** Minutes. */
  runtimeMin?: number;
  runtimeMax?: number;
  /** Lowest average rating, above 0 and at most 10. */
  minRating?: number;
  /** Original language as listed by GET /catalog/facets, e.g. "English". */
  language?: string;
  /** Person id from GET /people: films this person directed or acted in. */
  person?: number;
  /**
   * The chosen order. Absent means the default for the search (see defaultSortFor); parsing
   * drops a sort equal to that default, so changing `q` changes the order with it.
   */
  sort?: SortOption;
}

// CatalogFilters must stay sendable as the API's filters (the AI search returns those too).
type AssertAssignable<T extends MovieFilters> = T;
export type CatalogFiltersMatchApi = AssertAssignable<CatalogFilters>;

export const DEFAULT_FILTERS: CatalogFilters = { q: '', genre: [] };

/** Order of keys in serialized URLs, so equal filters always produce the same string. */
const PARAM_ORDER = [
  'q',
  'genre',
  'yearFrom',
  'yearTo',
  'runtimeMin',
  'runtimeMax',
  'minRating',
  'language',
  'person',
  'sort',
] as const;

const GENRE_ORDER = new Map<string, number>(GENRE_SLUGS.map((slug, index) => [slug, index]));

function isGenreSlug(value: string): value is GenreSlug {
  return GENRE_ORDER.has(value);
}

function isSortOption(value: string): value is SortOption {
  return (SORT_OPTIONS as readonly string[]).includes(value);
}

// Each reader returns undefined for anything it cannot use. Plain functions rather than a
// schema library: these rules are short, and this code ships with the landing page.

/** Digits only, so "1e3", "0x10" or " 42" are not read as numbers. */
function readInteger(raw: string | undefined, min: number, max: number): number | undefined {
  if (raw === undefined || !/^\d{1,9}$/.test(raw)) return undefined;
  const value = Number(raw);
  return value >= min && value <= max ? value : undefined;
}

/** Any number form ("7", "7.25", " 8 "), rounded to one decimal, above 0 and at most 10. */
function readRating(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Math.round(Number(raw) * 10) / 10;
  return Number.isFinite(value) && value > 0 && value <= 10 ? value : undefined;
}

function readQuery(raw: string): string {
  return raw.trim().slice(0, MAX_QUERY_LENGTH).trim();
}

/** Known slugs only, lower-cased, each once, in the API's order. */
function readGenres(raw: string[]): GenreSlug[] {
  return [...new Set(raw.map((value) => value.trim().toLowerCase()))]
    .filter(isGenreSlug)
    .sort((a, b) => (GENRE_ORDER.get(a) ?? 0) - (GENRE_ORDER.get(b) ?? 0));
}

function readLanguage(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value && value.length <= MAX_LANGUAGE_LENGTH ? value : undefined;
}

function readSort(raw: string | undefined): SortOption | undefined {
  return raw !== undefined && isSortOption(raw) ? raw : undefined;
}

/** Swaps a reversed range ("from 2000 to 1990") instead of dropping it: the intent is clear. */
function orderRange(from: number | undefined, to: number | undefined) {
  return from !== undefined && to !== undefined && from > to ? [to, from] : [from, to];
}

/** Reads filters from a URL query string. Never throws. */
export function parseFilters(input: URLSearchParams | string): CatalogFilters {
  const params = typeof input === 'string' ? new URLSearchParams(input) : input;
  // Repeated scalar parameters keep the first value; empty strings count as missing.
  const first = (name: string) => params.get(name) || undefined;

  const parsed = {
    q: readQuery(params.get('q') ?? ''),
    genre: readGenres(params.getAll('genre')),
    yearFrom: readInteger(first('yearFrom'), YEAR_RANGE.min, YEAR_RANGE.max),
    yearTo: readInteger(first('yearTo'), YEAR_RANGE.min, YEAR_RANGE.max),
    runtimeMin: readInteger(first('runtimeMin'), RUNTIME_RANGE.min, RUNTIME_RANGE.max),
    runtimeMax: readInteger(first('runtimeMax'), RUNTIME_RANGE.min, RUNTIME_RANGE.max),
    minRating: readRating(first('minRating')),
    language: readLanguage(first('language')),
    person: readInteger(first('person'), 1, Number.MAX_SAFE_INTEGER),
    sort: readSort(first('sort')),
  };

  const [yearFrom, yearTo] = orderRange(parsed.yearFrom, parsed.yearTo);
  const [runtimeMin, runtimeMax] = orderRange(parsed.runtimeMin, parsed.runtimeMax);
  // The default for the search is implied, and relevance without search text is a 400.
  const sort =
    parsed.sort === defaultSortFor(parsed.q) || (parsed.sort === 'relevance' && !parsed.q)
      ? undefined
      : parsed.sort;

  return withoutUndefined({ ...parsed, yearFrom, yearTo, runtimeMin, runtimeMax, sort });
}

/** Drops keys whose value is undefined, so unset filters are absent rather than present. */
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/**
 * Writes filters as URL parameters: defaults are left out and keys come in a fixed order, so
 * equal filters always give the same URL. Input is normalized through parseFilters first.
 */
export function serializeFilters(filters: Partial<CatalogFilters>): URLSearchParams {
  const normalized = normalize(filters);
  const params = new URLSearchParams();

  for (const key of PARAM_ORDER) {
    const value = normalized[key];
    if (key === 'genre') {
      for (const slug of normalized.genre) params.append('genre', slug);
    } else if (key === 'q') {
      if (normalized.q) params.set('q', normalized.q);
    } else if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  return params;
}

/**
 * The query for GET /api/v1/movies: only the filters that are set (the API rejects unknown
 * keys and empty values) and no `sort` when it is the default for the search.
 */
export function toMovieListQuery(
  filters: Partial<CatalogFilters>,
  page: { cursor?: string; limit?: number } = {},
): MovieListQuery {
  const { q, genre, ...rest } = normalize(filters);
  const query: MovieListQuery = { ...rest };
  if (q) query.q = q;
  if (genre.length > 0) query.genre = genre;
  if (page.cursor !== undefined) query.cursor = page.cursor;
  if (page.limit !== undefined) query.limit = page.limit;
  return query;
}

/** Filters from the API's shape (an AI search result) to the catalog's, validated the same way. */
export function fromMovieFilters(filters: MovieFilters): CatalogFilters {
  return normalize({ ...filters, q: filters.q ?? '', genre: filters.genre ?? [] });
}

/** Fills defaults and drops invalid values, by going through the same parser as URLs. */
function normalize(filters: Partial<CatalogFilters>): CatalogFilters {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) for (const item of value) params.append(key, String(item));
    else if (value !== undefined && value !== null) params.set(key, String(value));
  }
  return parseFilters(params);
}

/**
 * React Query key for a catalog page list. Built from the serialized form, so filters that
 * produce the same URL share one cache entry. Invalidate every list with
 * `queryKeys.movies.lists`.
 */
export function filtersToQueryKey(filters: Partial<CatalogFilters>) {
  return queryKeys.movies.list(serializeFilters(filters).toString());
}

/**
 * Number of active refinements for a "Filters (3)" badge: each genre counts once, and each
 * range, minimum rating, language and person counts once. The search text and sort are not
 * filters and are not counted.
 */
export function countActiveFilters(filters: CatalogFilters): number {
  let count = filters.genre.length;
  if (filters.yearFrom !== undefined || filters.yearTo !== undefined) count += 1;
  if (filters.runtimeMin !== undefined || filters.runtimeMax !== undefined) count += 1;
  if (filters.minRating !== undefined) count += 1;
  if (filters.language !== undefined) count += 1;
  if (filters.person !== undefined) count += 1;
  return count;
}

/** Display names the URL does not carry. Without them, chips fall back to the raw value. */
export interface FilterLabelLookup {
  /** From GET /genres or the facets, e.g. "science-fiction" to "Science Fiction". */
  genreName?: (slug: GenreSlug) => string | undefined;
  /** From GET /people/{id} (or the picker's last answer): the URL only has the id. */
  personName?: (id: number) => string | undefined;
  languageName?: (language: string) => string | undefined;
}

export interface FilterChipModel {
  /** Stable React key, e.g. "genre:drama" or "year". */
  id: string;
  label: string;
  /** The filters with this one removed, ready for serializeFilters. */
  without: CatalogFilters;
}

function rangeLabel(from: number | undefined, to: number | undefined, unit = ''): string {
  if (from !== undefined && to !== undefined) {
    return from === to ? `${from}${unit}` : `${from}–${to}${unit}`;
  }
  return from !== undefined ? `From ${from}${unit}` : `Up to ${to}${unit}`;
}

/** One removable chip per active filter, in the order they appear in the URL. */
export function getFilterChips(
  filters: CatalogFilters,
  lookup: FilterLabelLookup = {},
): FilterChipModel[] {
  const chips: FilterChipModel[] = [];

  for (const slug of filters.genre) {
    chips.push({
      id: `genre:${slug}`,
      label: lookup.genreName?.(slug) ?? slug,
      without: { ...filters, genre: filters.genre.filter((other) => other !== slug) },
    });
  }
  if (filters.yearFrom !== undefined || filters.yearTo !== undefined) {
    chips.push({
      id: 'year',
      label: rangeLabel(filters.yearFrom, filters.yearTo),
      without: withoutUndefined({ ...filters, yearFrom: undefined, yearTo: undefined }),
    });
  }
  if (filters.runtimeMin !== undefined || filters.runtimeMax !== undefined) {
    chips.push({
      id: 'runtime',
      label: rangeLabel(filters.runtimeMin, filters.runtimeMax, ' min'),
      without: withoutUndefined({ ...filters, runtimeMin: undefined, runtimeMax: undefined }),
    });
  }
  if (filters.minRating !== undefined) {
    chips.push({
      id: 'minRating',
      label: `Rated ${filters.minRating}+`,
      without: withoutUndefined({ ...filters, minRating: undefined }),
    });
  }
  if (filters.language !== undefined) {
    const language = filters.language;
    chips.push({
      id: 'language',
      label: lookup.languageName?.(language) ?? language,
      without: withoutUndefined({ ...filters, language: undefined }),
    });
  }
  if (filters.person !== undefined) {
    const id = filters.person;
    chips.push({
      id: 'person',
      label: `With ${lookup.personName?.(id) ?? `person ${id}`}`,
      without: withoutUndefined({ ...filters, person: undefined }),
    });
  }
  return chips;
}
