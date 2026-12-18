import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { queryKeys } from '@/api/queries';
import type { MovieSummary, Page } from '@/api/types';
import { filtersToQueryKey, toMovieListQuery, type CatalogFilters } from './filters';

/** Films per request; the grid and its skeleton are laid out for this. */
export const CATALOG_PAGE_SIZE = 24;

export type MovieListPage = Page<MovieSummary>;
type MovieListData = InfiniteData<MovieListPage, string | undefined>;

/** GET /movies for one set of filters, a page of 24 at a time (keyset cursor). */
export function movieListQueryOptions(filters: CatalogFilters) {
  return infiniteQueryOptions({
    queryKey: filtersToQueryKey(filters),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/movies', {
          params: {
            query: toMovieListQuery(filters, { cursor: pageParam, limit: CATALOG_PAGE_SIZE }),
          },
          signal,
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/**
 * Keeps only the first cached page of the list for `filters`. Called before the user moves to
 * other filters: a list opened by a new choice starts at the top with one page, instead of
 * showing (and refetching) every page loaded the last time those filters were on screen. Back
 * and Forward do not go through here, so they find all their pages for scroll restoration.
 */
export function keepFirstPageOnly(queryClient: QueryClient, filters: CatalogFilters) {
  const queryKey = filtersToQueryKey(filters);
  const state = queryClient.getQueryState<MovieListData>(queryKey);
  const data = state?.data;
  if (!state || !data || data.pages.length <= 1) return;
  queryClient.setQueryData<MovieListData>(
    queryKey,
    { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
    // Keep the original time, so trimming does not make old data look fresh.
    { updatedAt: state.dataUpdatedAt },
  );
}

/** The films of every loaded page, in order, each film once. */
export function flattenPages(pages: readonly MovieListPage[]): MovieSummary[] {
  // Keyset pages do not overlap, but a film whose sort value changed between two requests
  // (a new rating) could appear twice, and React needs unique keys.
  const seen = new Set<number>();
  const movies: MovieSummary[] = [];
  for (const page of pages) {
    for (const movie of page.items) {
      if (seen.has(movie.id)) continue;
      seen.add(movie.id);
      movies.push(movie);
    }
  }
  return movies;
}

/** Filter options: every genre and language with its number of films, year and runtime ranges. */
export const catalogFacetsQueryOptions = queryOptions({
  queryKey: queryKeys.catalog.facets,
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/catalog/facets', { signal })),
  // Changes only when editors add or remove films; a few minutes old is fine.
  staleTime: 10 * 60_000,
});

/** GET /people/{id}, for the name on a "With <person>" chip (the URL only carries the id). */
export function personQueryOptions(id: number | undefined) {
  return queryOptions({
    queryKey: queryKeys.people.detail(id ?? 0),
    queryFn:
      id === undefined
        ? skipToken
        : ({ signal }) =>
            unwrap(api.GET('/api/v1/people/{id}', { params: { path: { id } }, signal })),
    staleTime: 10 * 60_000,
  });
}
