import {
  infiniteQueryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { queryKeys } from '@/api/queries';
import type { Review, ReviewStatus } from '@/api/types';
import { mapPagedItems, prependPagedItem, removePagedItem, type PagedData } from './paged-cache';

/** GET /movies/{id}/reviews: newest first, one page at a time. */
export function movieReviewsQueryOptions(movieId: number) {
  return infiniteQueryOptions({
    queryKey: queryKeys.movies.reviews(movieId),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/movies/{id}/reviews', {
          params: { path: { id: movieId }, query: { cursor: pageParam } },
          signal,
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

function updateCachedReviews(
  queryClient: QueryClient,
  movieId: number,
  update: (data: PagedData<Review> | undefined) => PagedData<Review> | undefined,
) {
  queryClient.setQueryData<PagedData<Review>>(queryKeys.movies.reviews(movieId), update);
}

/**
 * After any review change: the movie's review count (visible reviews) and the moderation queue
 * may differ now. The movie's own list was already updated from the server's answer, so it is
 * only marked stale: reloading every loaded page now would cost requests and could move the
 * list under the user's focus. It reloads the next time it is shown.
 */
function refreshAfterReviewChange(queryClient: QueryClient, movieId: number) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.movies.detail(movieId), exact: true });
  void queryClient.invalidateQueries({
    queryKey: queryKeys.movies.reviews(movieId),
    refetchType: 'none',
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.moderation.all });
}

export function useCreateReview(movieId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      unwrap(
        api.POST('/api/v1/movies/{id}/reviews', {
          params: { path: { id: movieId } },
          body: { body },
        }),
      ),
    onSuccess: (review) => {
      updateCachedReviews(queryClient, movieId, (data) => prependPagedItem(data, review));
      refreshAfterReviewChange(queryClient, movieId);
    },
  });
}

export function useUpdateReview(movieId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) =>
      unwrap(api.PATCH('/api/v1/reviews/{id}', { params: { path: { id } }, body: { body } })),
    onSuccess: (review) => {
      updateCachedReviews(queryClient, movieId, (data) =>
        mapPagedItems(data, (item) => (item.id === review.id ? review : item)),
      );
      refreshAfterReviewChange(queryClient, movieId);
    },
  });
}

export function useDeleteReview(movieId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/v1/reviews/{id}', { params: { path: { id } } })),
    onSuccess: (_nothing, id) => {
      updateCachedReviews(queryClient, movieId, (data) => removePagedItem(data, id));
      refreshAfterReviewChange(queryClient, movieId);
    },
  });
}

/** Hide or show a review (editors and admins). */
export function useModerateReview(movieId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: ReviewStatus }) =>
      unwrap(
        api.PATCH('/api/v1/reviews/{id}/moderation', {
          params: { path: { id } },
          body: { status },
        }),
      ),
    onSuccess: (review) => {
      updateCachedReviews(queryClient, movieId, (data) =>
        mapPagedItems(data, (item) => (item.id === review.id ? review : item)),
      );
      refreshAfterReviewChange(queryClient, movieId);
    },
  });
}
