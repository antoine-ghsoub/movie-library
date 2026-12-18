import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { isApiError } from '@/api/error';
import { queryKeys } from '@/api/queries';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion, SkeletonText } from '@/components/feedback/LoadingRegion';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';
import { loginPath } from '@/lib/redirect';
import { showToast } from '@/lib/toast';
import { pagedItems, pagedTotal } from '../../paged-cache';
import { movieReviewsQueryOptions, useCreateReview } from '../../reviews';
import { useFocusAfterRemoval } from '../../use-focus-after-removal';
import { ReviewForm } from './ReviewForm';
import { ReviewItem } from './ReviewItem';

const numberFormat = new Intl.NumberFormat('en');

/**
 * The reviews section of a movie page: newest first with "Load more", and a form for members
 * who have not reviewed the film yet (one review per member and film; their own review shows
 * in the list with Edit and Delete).
 */
export function MovieReviews({ movieId }: { movieId: number }) {
  const { user } = useSession();
  const location = useLocation();
  const query = useInfiniteQuery(movieReviewsQueryOptions(movieId));
  const reviews = pagedItems(query.data);
  const ownReview = reviews.find((review) => review.isMine);
  // After a 409 the form stays, with its message and the text typed, even once the earlier
  // review has loaded: the user may want to copy the text into it.
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);

  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { listRef, noteRemoval } = useFocusAfterRemoval(
    reviews.map((review) => review.id),
    headingRef,
  );

  // After publishing, focus moves to the new review: the form the user was in has gone.
  const focusReviewId = useRef<number | null>(null);
  useEffect(() => {
    if (focusReviewId.current === null) return;
    const item = listRef.current?.querySelector<HTMLElement>(
      `[data-review-id="${focusReviewId.current}"]`,
    );
    if (!item) return;
    focusReviewId.current = null;
    item.focus();
  });

  return (
    <section aria-labelledby={headingId} className="grid gap-5">
      <h2
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-2xl font-semibold tracking-tight focus:outline-none"
      >
        Reviews
        {query.data && (
          <>
            {' '}
            <span className="tnum text-lg font-normal text-muted-foreground">
              ({numberFormat.format(pagedTotal(query.data))})
            </span>
          </>
        )}
      </h2>

      {!user && (
        <p className="text-muted-foreground">
          <Link
            to={loginPath(location)}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Sign in to write a review
          </Link>
        </p>
      )}
      {user && query.isSuccess && (!ownReview || alreadyReviewed) && (
        <NewReview
          movieId={movieId}
          onPublished={(id) => {
            focusReviewId.current = id;
          }}
          onAlreadyReviewed={() => setAlreadyReviewed(true)}
        />
      )}

      {query.isPending ? (
        <LoadingRegion label="Loading reviews…" className="grid gap-4">
          <SkeletonText lines={3} />
          <SkeletonText lines={2} />
        </LoadingRegion>
      ) : query.isError && reviews.length === 0 ? (
        <ErrorState
          size="inline"
          title="The reviews could not load"
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      ) : reviews.length === 0 ? (
        <p className="text-muted-foreground">No reviews yet.</p>
      ) : (
        <ul ref={listRef} className="grid gap-4">
          {reviews.map((review, index) => (
            <li key={review.id}>
              <ReviewItem
                review={review}
                movieId={movieId}
                onRemoving={() => noteRemoval(review.id, index)}
              />
            </li>
          ))}
        </ul>
      )}

      {query.isFetchNextPageError && (
        <ErrorState
          size="inline"
          title="More reviews could not load"
          onRetry={() => void query.fetchNextPage()}
        />
      )}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <div>
          <Button
            variant="outline"
            aria-disabled={query.isFetchingNextPage || undefined}
            onClick={() => {
              if (!query.isFetchingNextPage) void query.fetchNextPage();
            }}
          >
            {query.isFetchingNextPage ? 'Loading…' : 'Load more reviews'}
          </Button>
        </div>
      )}
    </section>
  );
}

interface NewReviewProps {
  movieId: number;
  onPublished: (reviewId: number) => void;
  /** The API answered 409: this member reviewed the film before. */
  onAlreadyReviewed: () => void;
}

function NewReview({ movieId, onPublished, onAlreadyReviewed }: NewReviewProps) {
  const queryClient = useQueryClient();
  const createReview = useCreateReview(movieId);

  return (
    <div className="rounded-lg border border-dashed p-4 sm:p-5">
      <ReviewForm
        label="Write a review"
        submitLabel="Publish review"
        onSubmit={async (body) => {
          try {
            const review = await createReview.mutateAsync(body);
            onPublished(review.id);
            showToast('success', 'Your review is published.');
          } catch (error) {
            // The earlier review may be on a page not loaded yet, or written in another tab:
            // reload the list so it shows up with its Edit button. The form shows the API's
            // message ("Edit your review instead").
            if (isApiError(error) && error.status === 409) {
              onAlreadyReviewed();
              void queryClient.invalidateQueries({ queryKey: queryKeys.movies.reviews(movieId) });
            }
            throw error;
          }
        }}
      />
    </div>
  );
}
