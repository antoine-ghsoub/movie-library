import { LoaderCircle } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, type MouseEvent } from 'react';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Button } from '@/components/ui/button';

/** Start loading the next page this far before the button scrolls into view. */
const PRELOAD_MARGIN = '0px 0px 600px 0px';

interface LoadMoreProps {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** The last request for a next page failed. */
  isError: boolean;
  onLoadMore: () => void;
  /** "That's all 500 films." */
  endMessage: string;
}

/**
 * The end of the grid. A real "Load more films" button is always there while more pages exist,
 * so keyboard and screen-reader users have the same path as everyone else; an
 * IntersectionObserver presses it early for those who scroll. The button stays in place while a
 * page loads, so focus does not move; new cards appear above it.
 */
export function LoadMore({
  hasNextPage,
  isFetchingNextPage,
  isError,
  onLoadMore,
  endMessage,
}: LoadMoreProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLParagraphElement>(null);
  // Set when the focused button was pressed: if that page is the last, the button disappears and
  // focus moves to the end message instead of being lost.
  const focusEndWhenDone = useRef(false);

  // After a failed request the observer stays off: retrying is the user's choice.
  const canAutoLoad = hasNextPage && !isFetchingNextPage && !isError;
  const loadFromObserver = useEffectEvent(() => onLoadMore());

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!canAutoLoad || !sentinel) return;
    // A new observer after every page: its first report says whether the button is still in
    // range (a tall screen), which keeps loading until the screen is full.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadFromObserver();
      },
      { rootMargin: PRELOAD_MARGIN },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [canAutoLoad]);

  useEffect(() => {
    if (isFetchingNextPage) return;
    if (focusEndWhenDone.current && !hasNextPage) endRef.current?.focus();
    focusEndWhenDone.current = false;
  }, [isFetchingNextPage, hasNextPage]);

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Not `disabled` while loading: a disabled button drops keyboard focus.
    if (isFetchingNextPage) return;
    focusEndWhenDone.current = document.activeElement === event.currentTarget;
    onLoadMore();
  }

  return (
    <div ref={sentinelRef} className="mt-10 flex flex-col items-center gap-3">
      {isError && (
        <ErrorState
          size="inline"
          title="Could not load more films"
          description="Check your connection, then try again."
          className="py-0"
        />
      )}
      {hasNextPage ? (
        <Button
          variant="outline"
          size="lg"
          aria-disabled={isFetchingNextPage || undefined}
          onClick={handleClick}
        >
          {isFetchingNextPage && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}
          Load more films
        </Button>
      ) : (
        <p ref={endRef} tabIndex={-1} className="rounded-sm px-2 text-sm text-muted-foreground">
          {endMessage}
        </p>
      )}
    </div>
  );
}
