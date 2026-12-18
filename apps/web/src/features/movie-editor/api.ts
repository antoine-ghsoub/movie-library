import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { queryKeys } from '@/api/queries';
import type { CreateMovieInput, MovieDetail, UpdateMovieInput } from '@/api/types';

/**
 * Server state for the movie editor. Query functions return the API's answer unchanged, so a
 * cache entry looks the same whichever feature filled it (the detail page shares the movie key,
 * the catalog shares genres and facets).
 */

export const movieQueryOptions = (id: number) =>
  queryOptions({
    queryKey: queryKeys.movies.detail(id),
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/movies/{id}', { params: { path: { id } }, signal })),
  });

export const genresQueryOptions = queryOptions({
  queryKey: queryKeys.catalog.genres,
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/genres', { signal })),
  // The genre list is fixed by the server's code.
  staleTime: Infinity,
});

export const facetsQueryOptions = queryOptions({
  queryKey: queryKeys.catalog.facets,
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/catalog/facets', { signal })),
});

/** The API's limit on the people search text (PersonQueryDto.q: `@Length(1, 100)`). */
export const PEOPLE_QUERY_MAX = 100;

/**
 * People whose name starts with `q`. Each search text is its own cache entry, so an answer that
 * arrives late can only fill its own entry, never the list for newer text; and React Query
 * aborts the request of a text the picker no longer shows, because the query uses `signal`.
 */
export const peopleSearchQueryOptions = (q: string) =>
  queryOptions({
    queryKey: queryKeys.people.search(q),
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/people', { params: { query: { q } }, signal })),
    staleTime: 60_000,
  });

/**
 * After a film is added, changed, deleted or restored: every catalog list, detail and review
 * page, and the facet counts, may be out of date.
 */
export function invalidateCatalog(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.movies.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.facets });
}

/** Stores the server's copy of a film. Call after invalidateCatalog, which would mark it stale. */
function storeMovie(queryClient: QueryClient, movie: MovieDetail) {
  queryClient.setQueryData(queryKeys.movies.detail(movie.id), movie);
}

export function useCreateMovie() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMovieInput) => unwrap(api.POST('/api/v1/movies', { body })),
    onSuccess: (movie) => {
      invalidateCatalog(queryClient);
      storeMovie(queryClient, movie);
    },
  });
}

export function useUpdateMovie(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateMovieInput) =>
      unwrap(api.PATCH('/api/v1/movies/{id}', { params: { path: { id } }, body })),
    onSuccess: (movie) => {
      invalidateCatalog(queryClient);
      storeMovie(queryClient, movie);
    },
  });
}

/**
 * Soft delete (editor and above): the film leaves the catalog; an admin can restore it. The
 * caller updates the cache, because the right order depends on where the user goes next.
 */
export function useDeleteMovie(id: number) {
  return useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/movies/{id}', { params: { path: { id } } })),
  });
}

/** Undoes a soft delete. Admins only: the API answers 403 to editors. */
export function useRestoreMovie(id: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/movies/{id}/restore', { params: { path: { id } } })),
    onSuccess: (movie) => {
      invalidateCatalog(queryClient);
      storeMovie(queryClient, movie);
    },
  });
}
