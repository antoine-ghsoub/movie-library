import { z } from 'zod';
import { GENRES, MIN_MOVIE_YEAR, type GenreSlug } from '../../../common/domain.js';
import { toFtsQuery } from '../../../common/search/fts-query.js';
import {
  MAX_FILTER_RUNTIME,
  MIN_FILTER_RUNTIME,
  MOVIE_SORTS,
  type MovieFiltersDto,
  type MovieSort,
} from '../../movies/dto/movie-filters.dto.js';
import { describeFilters } from './describe-filters.js';
import {
  clampInteger,
  MAX_EXPLANATION_LENGTH,
  MAX_GENRES,
  MAX_KEYWORDS_LENGTH,
  toSingleLine,
  truncate,
  withoutUndefined,
  type CatalogContext,
  type Interpretation,
} from './interpretation.js';
import { EMPTY_AI_OUTPUT } from './prompt.js';

export interface PersonMatch {
  id: number;
  name: string;
}

export interface NormaliseContext extends Pick<CatalogContext, 'currentYear' | 'languages'> {
  /** The person with exactly this name (ignoring case), or null when none or several match. */
  findPerson(name: string): PersonMatch | null;
}

const MAX_PEOPLE = 3;
const MAX_PERSON_NAME_LENGTH = 100;

/*
 * Each property is checked on its own: a wrong type becomes "not set" (`.catch`) instead of
 * failing the whole answer, because the other properties are still useful. Unknown properties
 * are dropped. z.number() rejects NaN and Infinity.
 */
const numberOrNull = z.number().nullable().catch(null);
const aiOutputSchema = z.object({
  keywords: z.string().catch(''),
  genres: z.array(z.unknown()).catch([]),
  people: z.array(z.unknown()).catch([]),
  yearFrom: numberOrNull,
  yearTo: numberOrNull,
  runtimeMin: numberOrNull,
  runtimeMax: numberOrNull,
  minRating: numberOrNull,
  language: z.string().nullable().catch(null),
  sort: z.string().nullable().catch(null),
  explanation: z.string().catch(''),
});

const GENRE_BY_NAME = new Map<string, GenreSlug>(
  GENRES.flatMap((genre) => [
    [genre.slug, genre.slug],
    [genre.name.toLowerCase(), genre.slug],
  ]),
);

function ordered(
  low: number | undefined,
  high: number | undefined,
): [number | undefined, number | undefined] {
  return low !== undefined && high !== undefined && low > high ? [high, low] : [low, high];
}

/** 1 to 10, one decimal. Zero or less means "no minimum" (unrated movies have 0). */
function toMinRating(value: number | null): number | undefined {
  if (value === null || value <= 0) {
    return undefined;
  }
  return Math.round(Math.min(Math.max(value, 1), 10) * 10) / 10;
}

function toGenres(values: unknown[]): GenreSlug[] | undefined {
  const slugs = values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => GENRE_BY_NAME.get(value.trim().toLowerCase()))
    .filter((slug): slug is GenreSlug => slug !== undefined);
  const unique = [...new Set(slugs)].slice(0, MAX_GENRES);
  return unique.length > 0 ? unique : undefined;
}

/** The catalog's own spelling of the language, or undefined when it is not in the catalog. */
function toLanguage(value: string | null, languages: readonly string[]): string | undefined {
  const wanted = value?.trim().toLowerCase();
  return wanted ? languages.find((language) => language.toLowerCase() === wanted) : undefined;
}

function toNames(values: unknown[]): string[] {
  const names = values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => toSingleLine(value))
    .filter((name) => name !== '' && name.length <= MAX_PERSON_NAME_LENGTH);
  // Map keeps the first spelling of each name, in order.
  const unique = new Map<string, string>();
  for (const name of names) {
    if (!unique.has(name.toLowerCase())) {
      unique.set(name.toLowerCase(), name);
    }
  }
  return [...unique.values()].slice(0, MAX_PEOPLE);
}

function toSort(value: string | null, hasKeywords: boolean): MovieSort | undefined {
  const sort = MOVIE_SORTS.find((candidate) => candidate === value);
  // GET /movies rejects `relevance` without `q`.
  return sort === 'relevance' && !hasKeywords ? undefined : sort;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Turns the model's answer into filters for `GET /movies`, so that model output reaches SQL only
 * through the same validated query as a human's choice:
 *
 * - unknown genres dropped, at most 4; year and runtime ranges clamped to valid values and put in
 *   order; rating clamped to 1..10; a language kept only if the catalog has it;
 * - each name in `people` is looked up: the first that matches exactly one person becomes the
 *   `person` filter, the other names are added to the keywords (full-text search covers credits);
 * - keywords cut to the length of `q`; keywords with nothing searchable in them (toFtsQuery, as
 *   `GET /movies` decides it) dropped, and with them a `relevance` sort;
 * - the explanation made one plain line of at most 200 characters (described from the filters
 *   when the model gave none).
 *
 * Returns null when the answer is not an object with at least one expected property: there is
 * nothing to salvage (the caller reports `invalid_output`).
 */
export function normaliseAiOutput(
  structured: unknown,
  context: NormaliseContext,
): Interpretation | null {
  if (
    !isPlainObject(structured) ||
    !Object.keys(EMPTY_AI_OUTPUT).some((key) => key in structured)
  ) {
    return null;
  }
  const output = aiOutputSchema.parse(structured);

  const maxYear = context.currentYear + 5;
  const [yearFrom, yearTo] = ordered(
    clampInteger(output.yearFrom, MIN_MOVIE_YEAR, maxYear),
    clampInteger(output.yearTo, MIN_MOVIE_YEAR, maxYear),
  );
  const [runtimeMin, runtimeMax] = ordered(
    clampInteger(output.runtimeMin, MIN_FILTER_RUNTIME, MAX_FILTER_RUNTIME),
    clampInteger(output.runtimeMax, MIN_FILTER_RUNTIME, MAX_FILTER_RUNTIME),
  );

  let person: PersonMatch | null = null;
  const otherNames: string[] = [];
  for (const name of toNames(output.people)) {
    const match: PersonMatch | null = person ? null : context.findPerson(name);
    if (match) {
      person = match;
    } else {
      otherNames.push(name);
    }
  }

  const keywords = truncate(
    toSingleLine([output.keywords, ...otherNames].join(' ')),
    MAX_KEYWORDS_LENGTH,
  );
  // The same test as GET /movies: text with nothing searchable in it ("!!!") is no search.
  const hasKeywords = toFtsQuery(keywords) !== null;
  const filters = withoutUndefined<MovieFiltersDto>({
    q: hasKeywords ? keywords : undefined,
    genre: toGenres(output.genres),
    yearFrom,
    yearTo,
    runtimeMin,
    runtimeMax,
    minRating: toMinRating(output.minRating),
    language: toLanguage(output.language, context.languages),
    person: person?.id,
    sort: toSort(output.sort, hasKeywords),
  });

  const explanation = truncate(toSingleLine(output.explanation), MAX_EXPLANATION_LENGTH, true);
  return {
    filters,
    explanation: explanation === '' ? describeFilters(filters, person?.name) : explanation,
  };
}
