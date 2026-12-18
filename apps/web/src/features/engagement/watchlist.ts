import {
  infiniteQueryOptions,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { describeApiError } from '@/api/problem';
import { queryKeys } from '@/api/queries';
import type { MovieDetail, MovieSummary } from '@/api/types';
import { showToast } from '@/lib/toast';
import { mapPagedItems, removePagedItem, type PagedData } from './paged-cache';

/** GET /me/watchlist, most recently added first, one page at a time. */
export const watchlistQueryOptions = infiniteQueryOptions({
  queryKey: queryKeys.watchlist,
  queryFn: ({ pageParam, signal }) =>
    unwrap(api.GET('/api/v1/me/watchlist', { params: { query: { cursor: pageParam } }, signal })),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (page) => page.nextCursor ?? undefined,
});

/** Puts the server's answer into every cached view of the movie. */
function storeWatchlistFlag(queryClient: QueryClient, movieId: number, inWatchlist: boolean) {
  queryClient.setQueryData<MovieDetail>(
    queryKeys.movies.detail(movieId),
    (movie) => movie && { ...movie, inWatchlist },
  );
  // Catalog lists are paged movie lists too (the convention in api/queries.ts).
  queryClient.setQueriesData<PagedData<MovieSummary>>(
    { queryKey: queryKeys.movies.lists },
    (data) =>
      mapPagedItems(data, (movie) => (movie.id === movieId ? { ...movie, inWatchlist } : movie)),
  );

  if (inWatchlist) {
    // The film goes to the top of the watchlist, which only the server can build.
    void queryClient.invalidateQueries({ queryKey: queryKeys.watchlist });
  } else {
    // Removing is exact: drop the film from the loaded pages, and refresh on the next visit
    // rather than now, so the watchlist page does not reload under the user.
    queryClient.setQueryData<PagedData<MovieSummary>>(queryKeys.watchlist, (data) =>
      removePagedItem(data, movieId),
    );
    void queryClient.invalidateQueries({ queryKey: queryKeys.watchlist, refetchType: 'none' });
  }
}

function watchlistMutationKey(movieId: number) {
  return ['watchlist', 'toggle', movieId] as const;
}

/**
 * Adds (true) or removes (false) a movie on the caller's watchlist. The cache holds the server's
 * answers and useWatchlistState shows the pending choice on top, so a failed request needs no
 * undo: the button simply shows the saved state again. Requests for one movie run in order, so
 * the last click wins.
 */
export function useWatchlistToggle(movieId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: watchlistMutationKey(movieId),
    scope: { id: `watchlist-${movieId}` },
    mutationFn: async (add: boolean) => {
      const params = { path: { movieId } };
      if (add) await unwrap(api.PUT('/api/v1/me/watchlist/{movieId}', { params }));
      else await unwrap(api.DELETE('/api/v1/me/watchlist/{movieId}', { params }));
      return add;
    },
    onSuccess: (inWatchlist) => storeWatchlistFlag(queryClient, movieId, inWatchlist),
    onError: (error, add) => {
      showToast(
        'error',
        add ? 'The film was not added to your watchlist.' : 'The film is still on your watchlist.',
        { description: describeApiError(error) },
      );
    },
  });
}

/** Whether the movie shows as saved: the latest choice still being saved, else the server's. */
export function useWatchlistState(movieId: number, inWatchlist: boolean): boolean {
  const pendingChoices = useMutationState({
    filters: { mutationKey: watchlistMutationKey(movieId), status: 'pending' },
    select: (mutation) => mutation.state.variables as boolean,
  });
  return pendingChoices[pendingChoices.length - 1] ?? inWatchlist;
}
