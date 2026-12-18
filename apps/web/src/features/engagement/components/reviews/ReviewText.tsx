import { Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { formatReviewDate } from '../../review-text';

/**
 * A review body. Reviews are plain text: React inserts it as text, so markup a reviewer typed
 * shows as typed and never runs. `pre-wrap` keeps the author's line breaks.
 */
export function ReviewText({
  body,
  id,
  className,
}: {
  body: string;
  id?: string;
  className?: string;
}) {
  return (
    <p id={id} className={cn('leading-relaxed whitespace-pre-wrap wrap-anywhere', className)}>
      {body}
    </p>
  );
}

/** "★ 9/10", read as "Rated 9 out of 10". */
export function AuthorScore({ score }: { score: number }) {
  return (
    <span
      role="img"
      aria-label={`Rated ${score} out of 10`}
      className="tnum inline-flex items-center gap-1 text-sm font-medium"
    >
      <Star className="size-3.5 fill-primary text-primary" strokeWidth={1.75} />
      {score}/10
    </span>
  );
}

interface ReviewDatesProps {
  createdAt: string;
  updatedAt: string;
}

/** The publication date, and "Edited" when the author changed the text later. */
export function ReviewDates({ createdAt, updatedAt }: ReviewDatesProps) {
  const edited = updatedAt !== createdAt;
  return (
    <span className="text-sm text-muted-foreground">
      <time dateTime={createdAt}>{formatReviewDate(createdAt)}</time>
      {edited && (
        <>
          {' · '}
          <span>
            Edited <span className="sr-only">on {formatReviewDate(updatedAt)}</span>
          </span>
        </>
      )}
    </span>
  );
}

/** Marks a review that only its author and moderators can see. */
export function HiddenBadge() {
  return <Badge variant="destructive">Hidden</Badge>;
}
