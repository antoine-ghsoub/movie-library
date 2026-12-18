import { GENRES, type GenreSlug } from '../../../common/domain.js';
import type { MovieFiltersDto, MovieSort } from '../../movies/dto/movie-filters.dto.js';
import { MAX_EXPLANATION_LENGTH, truncate } from './interpretation.js';

const GENRE_NAMES = new Map<GenreSlug, string>(GENRES.map((genre) => [genre.slug, genre.name]));

/** How each sort reads at the end of the sentence; relevance is the default with keywords. */
const SORT_PHRASES: Record<MovieSort, string | null> = {
  popular: 'most popular first',
  relevance: null,
  title: 'A to Z',
  year: 'oldest first',
  '-year': 'newest first',
  '-rating': 'best rated first',
  '-created': 'recently added first',
};

/**
 * One plain sentence describing filters, for the user to check how their query was read:
 *
 *   { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 }
 *   -> 'Science Fiction films from 1990 to 1999 under 120 minutes'
 */
export function describeFilters(filters: MovieFiltersDto, personName?: string): string {
  const genres = (filters.genre ?? []).map((slug) => GENRE_NAMES.get(slug) ?? slug);
  const parts: string[] = [];

  if (filters.language) {
    parts.push(`in ${filters.language}`);
  }
  if (personName) {
    parts.push(`with ${personName}`);
  }
  if (filters.q) {
    parts.push(`matching "${filters.q}"`);
  }
  const years = describeYears(filters.yearFrom, filters.yearTo);
  if (years) {
    parts.push(years);
  }
  const runtime = describeRuntime(filters.runtimeMin, filters.runtimeMax);
  if (runtime) {
    parts.push(runtime);
  }
  if (filters.minRating !== undefined) {
    parts.push(`rated ${filters.minRating} or higher`);
  }

  let subject = parts.length > 0 ? 'Films' : 'All films';
  if (genres.length > 0) {
    subject = `${joinWithAnd(genres)} films`;
  }
  const sort = filters.sort ? SORT_PHRASES[filters.sort] : null;
  const sentence = [subject, ...parts].join(' ') + (sort ? `, ${sort}` : '');
  return truncate(sentence, MAX_EXPLANATION_LENGTH, true);
}

function describeYears(from: number | undefined, to: number | undefined): string | null {
  if (from !== undefined && to !== undefined) {
    return from === to ? `from ${from}` : `from ${from} to ${to}`;
  }
  if (from !== undefined) {
    return `from ${from} onwards`;
  }
  return to !== undefined ? `up to ${to}` : null;
}

function describeRuntime(min: number | undefined, max: number | undefined): string | null {
  if (min !== undefined && max !== undefined) {
    return `between ${min} and ${max} minutes`;
  }
  if (max !== undefined) {
    return `under ${max} minutes`;
  }
  return min !== undefined ? `over ${min} minutes` : null;
}

function joinWithAnd(items: string[]): string {
  return items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
