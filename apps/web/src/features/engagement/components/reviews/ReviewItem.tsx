import { Eye, EyeOff, Pencil, Trash } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { describeApiError } from '@/api/problem';
import type { Review } from '@/api/types';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useSession } from '@/features/auth/session';
import { showToast } from '@/lib/toast';
import { useDeleteReview, useModerateReview, useUpdateReview } from '../../reviews';
import { ReviewForm } from './ReviewForm';
import { AuthorScore, HiddenBadge, ReviewDates, ReviewText } from './ReviewText';

interface ReviewItemProps {
  review: Review;
  movieId: number;
  /** Called just before this review is deleted, so the list can keep keyboard focus. */
  onRemoving: () => void;
}

/**
 * One review on a movie page. What the caller may do follows the API's policy
 * (apps/api reviews.policy.ts): only the author edits; the author or a moderator (editor,
 * admin) deletes; moderators hide and show.
 */
export function ReviewItem({ review, movieId, onRemoving }: ReviewItemProps) {
  const { hasRole } = useSession();
  const isModerator = hasRole('editor');
  const canEdit = review.isMine;
  const canDelete = review.isMine || isModerator;
  const [editing, setEditing] = useState(false);

  const updateReview = useUpdateReview(movieId);
  const deleteReview = useDeleteReview(movieId);
  const moderateReview = useModerateReview(movieId);

  // Focus goes back to the Edit button when the editor closes.
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    editButtonRef.current?.focus();
  }, [editing]);

  function closeEditor() {
    restoreFocus.current = true;
    setEditing(false);
  }

  const name = review.author.displayName;
  const subject = review.isMine ? 'your review' : `the review by ${name}`;
  const hidden = review.status === 'hidden';

  async function handleDelete() {
    onRemoving();
    try {
      await deleteReview.mutateAsync(review.id);
      showToast('success', review.isMine ? 'Your review is deleted.' : 'The review is deleted.');
    } catch (error) {
      showToast('error', 'The review was not deleted.', { description: describeApiError(error) });
      // Keeps the confirmation open, so the user can try again or cancel.
      throw error;
    }
  }

  function toggleHidden() {
    // One change at a time; the button is not disabled meanwhile, so it keeps focus.
    if (moderateReview.isPending) return;
    const status = hidden ? 'visible' : 'hidden';
    moderateReview.mutate(
      { id: review.id, status },
      {
        onSuccess: () =>
          showToast(
            'success',
            status === 'hidden'
              ? `The review by ${name} is hidden.`
              : `The review by ${name} is visible again.`,
          ),
        onError: (error) =>
          showToast('error', 'The review was not changed.', {
            description: describeApiError(error),
          }),
      },
    );
  }

  const headingId = `review-${review.id}-author`;
  return (
    <article
      aria-labelledby={headingId}
      data-review-id={review.id}
      // Focused from script after the user publishes this review.
      tabIndex={-1}
      className="grid gap-3 rounded-lg border bg-card p-4 text-card-foreground sm:p-5"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={headingId} className="font-semibold">
          {name}
        </h3>
        {review.isMine && <Badge variant="outline">You</Badge>}
        {review.authorScore !== null && <AuthorScore score={review.authorScore} />}
        <ReviewDates createdAt={review.createdAt} updatedAt={review.updatedAt} />
        {hidden && <HiddenBadge />}
      </header>

      {hidden && review.isMine && !isModerator && (
        <p className="text-sm text-muted-foreground">
          A moderator hid this review. Only you and the moderators can see it.
        </p>
      )}

      {editing ? (
        <ReviewForm
          label="Edit your review"
          submitLabel="Save changes"
          defaultBody={review.body}
          focusOnMount
          onCancel={closeEditor}
          onSubmit={async (body) => {
            await updateReview.mutateAsync({ id: review.id, body });
            showToast('success', 'Your review is updated.');
            closeEditor();
          }}
        />
      ) : (
        <ReviewText body={review.body} />
      )}

      {!editing && (canEdit || canDelete || isModerator) && (
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button
              ref={editButtonRef}
              variant="outline"
              size="sm"
              aria-label="Edit your review"
              onClick={() => setEditing(true)}
            >
              <Pencil aria-hidden />
              Edit
            </Button>
          )}
          {isModerator && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`${hidden ? 'Show' : 'Hide'} the review by ${name}`}
              onClick={toggleHidden}
            >
              {hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              {hidden ? 'Show' : 'Hide'}
            </Button>
          )}
          {canDelete && (
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="sm" aria-label={`Delete ${subject}`}>
                  <Trash aria-hidden />
                  Delete
                </Button>
              }
              title={review.isMine ? 'Delete your review?' : `Delete the review by ${name}?`}
              description="The review is removed for good. This cannot be undone."
              confirmLabel="Delete review"
              destructive
              onConfirm={handleDelete}
            />
          )}
        </div>
      )}
    </article>
  );
}
