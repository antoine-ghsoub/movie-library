import { Eye, EyeOff, Trash } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { ModerationReview } from '@/api/types';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AuthorScore, HiddenBadge, ReviewDates, ReviewText } from '@/features/engagement/light';
import { excerpt } from '../excerpt';
import { useQueueModeration } from '../queue';

/** Reviews longer than this many characters start collapsed. */
const EXCERPT_LENGTH = 280;

interface QueueItemProps {
  review: ModerationReview;
  /** Starts deleting the review (after the moderator confirmed). */
  onDelete: () => void;
}

/** One review in the moderation queue: its film, author and text, with Hide/Show and Delete. */
export function QueueItem({ review, onDelete }: QueueItemProps) {
  const { status, toggle } = useQueueModeration(review);
  const hidden = status === 'hidden';
  const titleId = useId();
  const name = review.author.displayName;

  return (
    <article
      aria-labelledby={titleId}
      className="grid gap-3 rounded-lg border bg-card p-4 text-card-foreground sm:p-5"
    >
      <header className="grid gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 id={titleId} className="font-display text-lg font-semibold">
            <Link
              to={`/movies/${review.movie.id}`}
              className="rounded-sm underline-offset-4 hover:underline"
            >
              {review.movie.title}
            </Link>
          </h3>
          {hidden ? <HiddenBadge /> : <Badge variant="outline">Visible</Badge>}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>
            By <span className="font-medium">{name}</span>
            {review.isMine && ' (you)'}
          </span>
          {review.authorScore !== null && <AuthorScore score={review.authorScore} />}
          <ReviewDates createdAt={review.createdAt} updatedAt={review.updatedAt} />
        </p>
      </header>

      <ReviewExcerpt body={review.body} />

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-label={`${hidden ? 'Show' : 'Hide'} the review by ${name}`}
          onClick={toggle}
        >
          {hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
          {hidden ? 'Show' : 'Hide'}
        </Button>
        <ConfirmDialog
          trigger={
            <Button variant="ghost" size="sm" aria-label={`Delete the review by ${name}`}>
              <Trash aria-hidden />
              Delete
            </Button>
          }
          title={`Delete the review by ${name}?`}
          description={`It disappears from “${review.movie.title}” for good. This cannot be undone.`}
          confirmLabel="Delete review"
          destructive
          // Not awaited: the dialog closes and the review leaves the queue at once.
          onConfirm={onDelete}
        />
      </div>
    </article>
  );
}

function ReviewExcerpt({ body }: { body: string }) {
  const [expanded, setExpanded] = useState(false);
  const textId = useId();
  const short = excerpt(body, EXCERPT_LENGTH);
  if (short === body) return <ReviewText body={body} />;

  return (
    <div className="grid justify-items-start gap-1">
      <ReviewText id={textId} body={expanded ? body : short} />
      <Button
        variant="link"
        size="sm"
        className="h-auto px-0"
        aria-expanded={expanded}
        aria-controls={textId}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? 'Show less' : 'Show the full review'}
      </Button>
    </div>
  );
}
