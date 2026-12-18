import type { MovieFiltersDto } from '../../movies/dto/movie-filters.dto.js';

/** What the interpreters know about the catalog. */
export interface CatalogContext {
  currentYear: number;
  /** Original languages present in the catalog, spelled as stored ("English", "Na'vi"). */
  languages: readonly string[];
  /** Earliest and latest release year in the catalog; null when it is empty. */
  yearRange: { min: number; max: number } | null;
}

/** A sentence understood as catalog filters, plus a sentence saying how it was understood. */
export interface Interpretation {
  filters: MovieFiltersDto;
  explanation: string;
}

/** Same limit as `q` on `GET /movies`. */
export const MAX_KEYWORDS_LENGTH = 200;
export const MAX_EXPLANATION_LENGTH = 200;
/** Each genre narrows the results (a movie must have all of them), so more is rarely useful. */
export const MAX_GENRES = 4;

/** Control and format characters (newlines, tabs, zero-width and bidi controls). */
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;

/** A copy without the undefined properties: in filters, an absent key means "not set". */
export function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** `value` rounded to an integer and clamped to `min..max`; undefined for null. */
export function clampInteger(value: number | null, min: number, max: number): number | undefined {
  return value === null ? undefined : Math.min(Math.max(Math.round(value), min), max);
}

/** Cache key of a query: NFKC, trimmed, lower-cased, whitespace collapsed. */
export function normaliseQuery(query: string): string {
  return query.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** One line of text: control characters removed and whitespace collapsed. */
export function toSingleLine(text: string): string {
  return text.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Cuts `text` to at most `maxLength` UTF-16 units at a word boundary when there is one in the
 * second half, never in the middle of a surrogate pair. `ellipsis` marks a cut sentence.
 */
export function truncate(text: string, maxLength: number, ellipsis = false): string {
  if (text.length <= maxLength) {
    return text;
  }
  const room = ellipsis ? maxLength - 1 : maxLength;
  let cut = text.slice(0, room);
  if (/[\uD800-\uDBFF]$/.test(cut)) {
    cut = cut.slice(0, -1);
  }
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > room / 2) {
    cut = cut.slice(0, lastSpace);
  }
  return ellipsis ? `${cut.trimEnd()}…` : cut.trimEnd();
}
