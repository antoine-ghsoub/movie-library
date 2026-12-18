// Test-only helpers for the catalog: fixtures and a fake GET /movies. Never imported by app code.
import type { HttpHandler } from 'msw';
import {
  GENRE_SLUGS,
  type CatalogFacets,
  type GenreSlug,
  type MovieSummary,
  type PersonDetail,
} from '@/api/types';
import { makeMovieSummary } from '@/test/fixtures';
import { mockApi } from '@/test/msw';

export const GENRE_NAMES: Record<GenreSlug, string> = {
  action: 'Action',
  adventure: 'Adventure',
  animation: 'Animation',
  comedy: 'Comedy',
  crime: 'Crime',
  documentary: 'Documentary',
  drama: 'Drama',
  family: 'Family',
  fantasy: 'Fantasy',
  history: 'History',
  horror: 'Horror',
  music: 'Music',
  mystery: 'Mystery',
  romance: 'Romance',
  'science-fiction': 'Science Fiction',
  thriller: 'Thriller',
  war: 'War',
  western: 'Western',
};

/** GET /catalog/facets: every genre (by name, as the API sorts them), three languages. */
export function makeFacets(overrides: Partial<CatalogFacets> = {}): CatalogFacets {
  return {
    genres: GENRE_SLUGS.map((slug, index) => ({
      slug,
      name: GENRE_NAMES[slug],
      count: 10 + index,
    })).sort((a, b) => a.name.localeCompare(b.name)),
    languages: [
      { value: 'English', count: 312 },
      { value: 'French', count: 41 },
      { value: 'Japanese', count: 27 },
    ],
    years: { min: 1920, max: 2025 },
    runtime: { min: 62, max: 229 },
    ...overrides,
  };
}

/** GET /people/{id}. */
export function makePerson(overrides: Partial<PersonDetail> = {}): PersonDetail {
  return { id: 31, name: 'Ridley Scott', directed: [], actedIn: [], ...overrides };
}

/** `count` films with distinct ids and titles ("Film 1", "Film 2", ...). */
export function makeMovies(count: number): MovieSummary[] {
  return Array.from({ length: count }, (_, index) =>
    makeMovieSummary({ title: `Film ${index + 1}`, year: 1950 + (index % 70) }),
  );
}

/** Cursor of the fake list: the offset of the next page, opaque to the app. */
const cursorAt = (offset: number) => `c${offset}`;

/**
 * GET /movies as a keyset-paged list over `movies` that ignores the filters. Every request's
 * query string is pushed onto `requests`, so tests can check exactly what was sent.
 */
export function movieListHandler(
  movies: readonly MovieSummary[],
  requests: URLSearchParams[] = [],
): HttpHandler {
  return mockApi.get('/api/v1/movies', ({ query }) => {
    requests.push(query);
    const cursor = query.get('cursor');
    const offset = cursor ? Number(cursor.slice(1)) : 0;
    const limit = Number(query.get('limit') ?? 24);
    const end = offset + limit;
    return {
      items: movies.slice(offset, end),
      nextCursor: end < movies.length ? cursorAt(end) : null,
      total: movies.length,
    };
  });
}
