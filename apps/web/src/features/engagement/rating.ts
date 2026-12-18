import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { describeApiError } from '@/api/problem';
import { queryKeys } from '@/api/queries';
import type { MovieDetail } from '@/api/types';
import { showToast } from '@/lib/toast';

/** The scores a member can give, as the API accepts them. */
export const RATING_SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** A score from 1 to 10, or null to remove the caller's rating. */
export type RatingChoice = number | null;

/** A movie's aggregate rating together with the caller's own score. */
export interface RatingState {
  /** 0 to 10, rounded to one decimal by the API; 0 when unrated. */
  ratingAvg: number;
  ratingCount: number;
  myRating: number | null;
}

/**
 * The aggregate once the caller's score changes from `state.myRating` to `score`. The API
 * rounds averages to one decimal, so this is a close estimate until the server answers.
 */
export function withMyRating(state: RatingState, score: RatingChoice): RatingState {
  const othersSum = state.ratingAvg * state.ratingCount - (state.myRating ?? 0);
  const othersCount = state.ratingCount - (state.myRating === null ? 0 : 1);
  const ratingCount = othersCount + (score === null ? 0 : 1);
  if (ratingCount <= 0) return { ratingAvg: 0, ratingCount: 0, myRating: null };

  const average = (othersSum + (score ?? 0)) / ratingCount;
  const ratingAvg = Math.min(10, Math.max(0, Math.round(average * 10) / 10));
  return { ratingAvg, ratingCount, myRating: score };
}

function ratingMutationKey(movieId: number) {
  return ['rating', movieId] as const;
}

/**
 * Sets (1-10) or removes (null) the caller's rating of a movie.
 *
 * The cache only ever holds what the server said; useRatingPreview shows the pending choice on
 * top of it. So a failed request needs no undo (the preview simply goes away), and an older
 * answer arriving while a newer choice is pending cannot overwrite what the user sees. Requests
 * for one movie run one after another, so the server keeps the last choice.
 */
export function useRateMovie(movieId: number) {
  const queryClient = useQueryClient();
  const mutationKey = ratingMutationKey(movieId);

  return useMutation({
    mutationKey,
    scope: { id: `rating-${movieId}` },
    mutationFn: async (score: RatingChoice): Promise<RatingState> => {
      const params = { path: { id: movieId } };
      if (score === null) {
        const aggregate = await unwrap(api.DELETE('/api/v1/movies/{id}/rating', { params }));
        return { ...aggregate, myRating: null };
      }
      const result = await unwrap(
        api.PUT('/api/v1/movies/{id}/rating', { params, body: { score } }),
      );
      return {
        ratingAvg: result.ratingAvg,
        ratingCount: result.ratingCount,
        myRating: result.score,
      };
    },
    onSuccess: (rating) => {
      queryClient.setQueryData<MovieDetail>(
        queryKeys.movies.detail(movieId),
        (movie) => movie && { ...movie, ...rating },
      );
    },
    onError: (error, score) => {
      showToast(
        'error',
        score === null ? 'Your rating was not removed.' : 'Your rating was not saved.',
        {
          description: describeApiError(error),
        },
      );
    },
    onSettled: () => {
      // Refresh other views once the last of several quick changes has settled.
      if (queryClient.isMutating({ mutationKey }) > 1) return;
      // Lists and cards show the average; the caller's review shows their score.
      void queryClient.invalidateQueries({ queryKey: queryKeys.movies.lists });
      void queryClient.invalidateQueries({ queryKey: queryKeys.movies.reviews(movieId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.watchlist });
    },
  });
}

/**
 * The movie's rating as the user should see it: the server's numbers with the latest choice
 * that is still being saved applied on top. `isSaving` is true while a choice is on its way.
 */
export function useRatingPreview(movie: RatingState & { id: number }): RatingState & {
  isSaving: boolean;
} {
  const pendingChoices = useMutationState({
    filters: { mutationKey: ratingMutationKey(movie.id), status: 'pending' },
    select: (mutation) => mutation.state.variables as RatingChoice,
  });
  const saved: RatingState = {
    ratingAvg: movie.ratingAvg,
    ratingCount: movie.ratingCount,
    myRating: movie.myRating,
  };
  const latest = pendingChoices[pendingChoices.length - 1];
  if (latest === undefined) return { ...saved, isSaving: false };
  return { ...withMyRating(saved, latest), isSaving: true };
}
