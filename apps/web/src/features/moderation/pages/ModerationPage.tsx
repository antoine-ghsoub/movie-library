import { useInfiniteQuery } from '@tanstack/react-query';
import { MessageSquareText } from 'lucide-react';
import { useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion, SkeletonText } from '@/components/feedback/LoadingRegion';
import { PageHeading } from '@/components/layout/PageHeading';
import { Button } from '@/components/ui/button';
import { pagedItems, pagedTotal, useFocusAfterRemoval } from '@/features/engagement/light';
import { usePageTitle } from '@/lib/page-title';
import { cn } from '@/lib/utils';
import { QueueItem } from '../components/QueueItem';
import {
  moderationQueueQueryOptions,
  parseQueueFilter,
  QUEUE_FILTERS,
  queueFilterSearch,
  useQueueDeletion,
  type QueueFilter,
} from '../queue';

const numberFormat = new Intl.NumberFormat('en');

const EMPTY_TITLES: Record<QueueFilter, string> = {
  all: 'No reviews yet',
  visible: 'No visible reviews',
  hidden: 'No hidden reviews',
};

function describeCount(count: number, filter: QueueFilter): string {
  const noun = count === 1 ? 'review' : 'reviews';
  const kind = filter === 'all' ? '' : `${filter} `;
  return `${numberFormat.format(count)} ${kind}${noun}`;
}

/** /moderation (editors and admins): every review, newest first, to hide, show or delete. */
export function ModerationPage() {
  usePageTitle('Moderation');
  const [searchParams] = useSearchParams();
  const filter = parseQueueFilter(searchParams.get('status'));
  const query = useInfiniteQuery(moderationQueueQueryOptions(filter));
  const { pendingIds, deleteReview } = useQueueDeletion();

  const loaded = pagedItems(query.data);
  // Reviews being deleted leave the queue at once; they come back if the server refuses.
  const reviews = loaded.filter((review) => !pendingIds.includes(review.id));
  const total = pagedTotal(query.data) - (loaded.length - reviews.length);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const { listRef, noteRemoval } = useFocusAfterRemoval(
    reviews.map((review) => review.id),
    headingRef,
  );

  return (
    <section className="grid gap-6">
      <div className="grid gap-2">
        <PageHeading ref={headingRef}>Review moderation</PageHeading>
        <p className="text-muted-foreground">
          Hidden reviews stay visible to their authors and to moderators only.
        </p>
      </div>

      <nav aria-label="Filter by status">
        <ul className="flex gap-1 border-b border-border">
          {QUEUE_FILTERS.map(({ value, label }) => (
            <li key={value}>
              <Link
                to={{ search: queueFilterSearch(value) }}
                aria-current={value === filter ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex h-10 items-center rounded-t-md border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground motion-colors hover:text-foreground',
                  value === filter && 'border-primary text-foreground',
                )}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {query.isPending ? (
        <LoadingRegion label="Loading reviews…" className="grid gap-4">
          <SkeletonText lines={4} />
          <SkeletonText lines={4} />
        </LoadingRegion>
      ) : query.isError && loaded.length === 0 ? (
        <ErrorState
          title="The reviews could not load"
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      ) : reviews.length === 0 && !query.hasNextPage ? (
        <EmptyState
          icon={MessageSquareText}
          title={EMPTY_TITLES[filter]}
          description={
            filter === 'all'
              ? 'Reviews show up here as soon as members write them.'
              : 'Try another filter.'
          }
          action={
            filter !== 'all' && (
              <Button asChild variant="outline">
                <Link to={{ search: '' }}>Show all reviews</Link>
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4">
          <h2 className="tnum text-sm font-medium text-muted-foreground">
            {describeCount(total, filter)}
          </h2>
          <ul ref={listRef} className="grid gap-4">
            {reviews.map((review, index) => (
              <li key={review.id}>
                <QueueItem
                  review={review}
                  onDelete={() => {
                    noteRemoval(review.id, index);
                    deleteReview(review);
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {query.isFetchNextPageError && (
        <ErrorState
          size="inline"
          title="More reviews could not load"
          onRetry={() => void query.fetchNextPage()}
        />
      )}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <div className="flex justify-center">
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
