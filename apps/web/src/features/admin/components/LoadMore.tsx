import { useRef } from 'react';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Button } from '@/components/ui/button';
import { formatCount } from '@/features/admin/format';

interface LoadMoreProps {
  shown: number;
  total: number;
  noun: { one: string; other: string };
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<{ hasNextPage: boolean }>;
}

/**
 * The end of a keyset-paged admin list: how many rows are shown, and a "Load more" button.
 * The count is a live region, so a new page or new filters are announced. When the last page
 * arrives the button goes away, and focus moves to the count instead of being lost.
 */
export function LoadMore({
  shown,
  total,
  noun,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
}: LoadMoreProps) {
  const statusRef = useRef<HTMLParagraphElement>(null);
  const totalText = `${formatCount(total)} ${total === 1 ? noun.one : noun.other}`;

  async function loadMore() {
    // aria-disabled rather than disabled while loading, so the button keeps keyboard focus.
    if (isFetchingNextPage) return;
    const result = await fetchNextPage();
    if (!result.hasNextPage) statusRef.current?.focus();
  }

  return (
    <div className="grid justify-items-center gap-3 py-2">
      <p
        ref={statusRef}
        tabIndex={-1}
        role="status"
        className="tnum text-sm text-muted-foreground focus:outline-none"
      >
        {hasNextPage ? `Showing ${formatCount(shown)} of ${totalText}` : `Showing all ${totalText}`}
      </p>
      {isFetchNextPageError ? (
        <ErrorState
          size="inline"
          title="Could not load more"
          description="Check your connection and try again."
          onRetry={() => void loadMore()}
          isRetrying={isFetchingNextPage}
        />
      ) : (
        hasNextPage && (
          <Button
            variant="outline"
            aria-disabled={isFetchingNextPage}
            onClick={() => void loadMore()}
          >
            {isFetchingNextPage ? 'Loading…' : `Load more ${noun.other}`}
          </Button>
        )
      )}
    </div>
  );
}
