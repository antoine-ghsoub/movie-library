import { z } from 'zod';

/**
 * Catalog search, filter and sort state, kept in the URL so that Back undoes a change and a
 * shared link reproduces the view. The parameter names are the API's (GET /movies), so the
 * same object can be sent to the server.
 *
 * Parsing never throws: a value that is malformed or out of range is dropped (treated as not
 * set) instead of breaking the page, because anyone can type a URL.
 */

export const SORT_OPTIONS = [
  'popular',
  'relevance',
  'title',
  'year',
  '-year',
  '-rating',
  '-created',
] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];
export const DEFAULT_SORT: SortOption = 'popular';

export const SORT_LABELS: Record<SortOption, string> = {
  popular: 'Most popular',
  relevance: 'Best match',
  title: 'Title (A–Z)',
  year: 'Oldest first',
  '-year': 'Newest first',
  '-rating': 'Highest rated',
  '-created': 'Recently added',
};

export const YEAR_RANGE = { min: 1870, max: 2100 } as const;
export const RUNTIME_RANGE = { min: 1, max: 1000 } as const;

export interface CatalogFilters {
  /** Free-text search; '' when there is none. */
  q: string;
  /** Genre slugs, deduplicated and sorted so equal filters always look the same. */
  genre: string[];
  yearFrom?: number;
  yearTo?: number;
  /** Minutes. */
  runtimeMin?: number;
  runtimeMax?: number;
  /** Lowest average rating, above 0 and at most 10. */
  minRating?: number;
  /** Language code, e.g. "en" or "fr". */
  language?: string;
  /** Person identifier from GET /people (a director or cast member). */
  person?: string;
  sort: SortOption;
}

export const DEFAULT_FILTERS: CatalogFilters = { q: '', genre: [], sort: DEFAULT_SORT };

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

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** An optional field: anything invalid becomes undefined instead of an error. */
function lenient<T extends z.ZodType>(schema: T) {
  return schema.optional().catch(undefined);
}

const integerIn = (min: number, max: number) => lenient(z.coerce.number().int().min(min).max(max));

const filtersSchema = z.object({
  q: z.string().trim().max(200).catch(''),
  genre: z
    .array(z.string())
    .catch([])
    .transform((values) =>
      [...new Set(values.map((value) => value.trim().toLowerCase()))]
        .filter((value) => value.length <= 40 && SLUG.test(value))
        .sort(),
    ),
  yearFrom: integerIn(YEAR_RANGE.min, YEAR_RANGE.max),
  yearTo: integerIn(YEAR_RANGE.min, YEAR_RANGE.max),
  runtimeMin: integerIn(RUNTIME_RANGE.min, RUNTIME_RANGE.max),
  runtimeMax: integerIn(RUNTIME_RANGE.min, RUNTIME_RANGE.max),
  minRating: lenient(
    z.coerce
      .number()
      .gt(0)
      .max(10)
      .transform((value) => Math.round(value * 10) / 10),
  ),
  language: lenient(
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/),
  ),
  person: lenient(
    z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,64}$/),
  ),
  sort: z.enum(SORT_OPTIONS).catch(DEFAULT_SORT),
});

/** Swaps a reversed range ("from 2000 to 1990") instead of dropping it: the intent is clear. */
function orderRange(from: number | undefined, to: number | undefined) {
  return from !== undefined && to !== undefined && from > to ? [to, from] : [from, to];
}

/** Reads filters from a URL query string. Never throws. */
export function parseFilters(input: URLSearchParams | string): CatalogFilters {
  const params = typeof input === 'string' ? new URLSearchParams(input) : input;
  // Repeated scalar parameters keep the first value; empty strings count as missing.
  const first = (name: string) => params.get(name) || undefined;

  const parsed = filtersSchema.parse({
    q: params.get('q') ?? '',
    genre: params.getAll('genre'),
    yearFrom: first('yearFrom'),
    yearTo: first('yearTo'),
    runtimeMin: first('runtimeMin'),
    runtimeMax: first('runtimeMax'),
    minRating: first('minRating'),
    language: first('language'),
    person: first('person'),
    sort: first('sort'),
  });

  const [yearFrom, yearTo] = orderRange(parsed.yearFrom, parsed.yearTo);
  const [runtimeMin, runtimeMax] = orderRange(parsed.runtimeMin, parsed.runtimeMax);
  // Relevance only means something for a text search.
  const sort = parsed.sort === 'relevance' && parsed.q === '' ? DEFAULT_SORT : parsed.sort;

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
    } else if (key === 'sort') {
      if (normalized.sort !== DEFAULT_SORT) params.set('sort', normalized.sort);
    } else if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  return params;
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
 * produce the same URL share one cache entry. Invalidate every list with `['movies', 'list']`.
 */
export function filtersToQueryKey(filters: Partial<CatalogFilters>) {
  return ['movies', 'list', serializeFilters(filters).toString()] as const;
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
  genreName?: (slug: string) => string | undefined;
  personName?: (id: string) => string | undefined;
  languageName?: (code: string) => string | undefined;
}

export interface FilterChipModel {
  /** Stable React key, e.g. "genre:drama" or "year". */
  id: string;
  label: string;
  /** The filters with this one removed, ready for serializeFilters. */
  without: CatalogFilters;
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' });

function defaultLanguageName(code: string): string {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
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
    const code = filters.language;
    chips.push({
      id: 'language',
      label: lookup.languageName?.(code) ?? defaultLanguageName(code),
      without: withoutUndefined({ ...filters, language: undefined }),
    });
  }
  if (filters.person !== undefined) {
    const id = filters.person;
    chips.push({
      id: 'person',
      label: `With ${lookup.personName?.(id) ?? id}`,
      without: withoutUndefined({ ...filters, person: undefined }),
    });
  }
  return chips;
}
