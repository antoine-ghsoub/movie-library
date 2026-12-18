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
import type { ModerationReview, ReviewStatus } from '@/api/types';
import { mapPagedItems, removePagedItem, type PagedData } from '@/features/engagement/light';
import { showToast } from '@/lib/toast';

/** The queue's status filter, kept in the URL as `?status=`; "all" is the absent parameter. */
export type QueueFilter = 'all' | ReviewStatus;

export const QUEUE_FILTERS: readonly { value: QueueFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'visible', label: 'Visible' },
  { value: 'hidden', label: 'Hidden' },
];

/** Reads `?status=`; anything other than a known status means all reviews. */
export function parseQueueFilter(raw: string | null): QueueFilter {
  return raw === 'visible' || raw === 'hidden' ? raw : 'all';
}

/** The search string for a filter: "" for all, "?status=hidden" otherwise. */
export function queueFilterSearch(filter: QueueFilter): string {
  return filter === 'all' ? '' : `?${new URLSearchParams({ status: filter })}`;
}

/** GET /moderation/reviews: every review, newest first, optionally of one status. */
export function moderationQueueQueryOptions(filter: QueueFilter) {
  return infiniteQueryOptions({
    queryKey: queryKeys.moderation.queue(filter),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/moderation/reviews', {
          params: {
            query: { cursor: pageParam, status: filter === 'all' ? undefined : filter },
          },
          signal,
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/**
 * After a moderator's change: every cached queue gets it now, and is marked for a refresh the
 * next time it is shown rather than at once, so a review hidden under "Visible" stays where the
 * moderator left it (with its Show button) instead of vanishing. The film's page and its reviews
 * reload, as its count of visible reviews changed.
 */
function storeQueueChange(
  queryClient: QueryClient,
  movieId: number,
  update: (
    data: PagedData<ModerationReview> | undefined,
  ) => PagedData<ModerationReview> | undefined,
) {
  queryClient.setQueriesData<PagedData<ModerationReview>>(
    { queryKey: queryKeys.moderation.all },
    update,
  );
  void queryClient.invalidateQueries({ queryKey: queryKeys.moderation.all, refetchType: 'none' });
  void queryClient.invalidateQueries({ queryKey: queryKeys.movies.detail(movieId) });
}

/**
 * Hide or show one review from the queue. Optimistic in the same way as ratings: the cache keeps
 * the server's answers and `status` is the choice still being saved, if any, so a failure needs
 * no undo. Changes to one review run in order, so the last click wins.
 */
export function useQueueModeration(review: ModerationReview) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    scope: { id: `moderate-review-${review.id}` },
    mutationFn: (status: ReviewStatus) =>
      unwrap(
        api.PATCH('/api/v1/reviews/{id}/moderation', {
          params: { path: { id: review.id } },
          body: { status },
        }),
      ),
    onSuccess: (saved) => {
      storeQueueChange(queryClient, review.movie.id, (data) =>
        mapPagedItems(data, (item) =>
          item.id === saved.id ? { ...item, status: saved.status } : item,
        ),
      );
      showToast(
        'success',
        saved.status === 'hidden'
          ? `The review by ${review.author.displayName} is hidden.`
          : `The review by ${review.author.displayName} is visible again.`,
      );
    },
    onError: (error) => {
      showToast('error', 'The review was not changed.', { description: describeApiError(error) });
    },
  });

  const status: ReviewStatus = mutation.isPending ? mutation.variables : review.status;
  return {
    status,
    toggle: () => mutation.mutate(status === 'hidden' ? 'visible' : 'hidden'),
  };
}

const deleteMutationKey = ['moderation', 'delete'] as const;

/**
 * Deletes reviews from the queue. Optimistic: `pendingIds` are the reviews being deleted, which
 * the page leaves out; if the server refuses, the review simply shows again, with a toast.
 */
export function useQueueDeletion() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: deleteMutationKey,
    mutationFn: async (review: ModerationReview) => {
      await unwrap(api.DELETE('/api/v1/reviews/{id}', { params: { path: { id: review.id } } }));
    },
    onSuccess: (_nothing, review) => {
      storeQueueChange(queryClient, review.movie.id, (data) => removePagedItem(data, review.id));
      showToast('success', `The review by ${review.author.displayName} is deleted.`);
    },
    onError: (error) => {
      showToast('error', 'The review was not deleted.', { description: describeApiError(error) });
    },
  });
  const pendingIds = useMutationState({
    filters: { mutationKey: deleteMutationKey, status: 'pending' },
    select: (pending) => (pending.state.variables as ModerationReview).id,
  });

  return { pendingIds, deleteReview: mutation.mutate };
}
