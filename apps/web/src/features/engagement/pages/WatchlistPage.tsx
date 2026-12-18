import { useInfiniteQuery } from '@tanstack/react-query';
import { Bookmark } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { toMovieCardData } from '@/api/mappers';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { PageHeading } from '@/components/layout/PageHeading';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { MovieCard } from '@/features/catalog';
import { usePageTitle } from '@/lib/page-title';
import { WatchlistButton } from '../components/WatchlistButton';
import { pagedItems, pagedTotal } from '../paged-cache';
import { useFocusAfterRemoval } from '../use-focus-after-removal';
import { watchlistQueryOptions } from '../watchlist';

const numberFormat = new Intl.NumberFormat('en');

/** Poster grid: 2 columns on phones up to 7 on wide screens, as in the catalog. */
const gridClasses =
  'grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7';

/** /watchlist: the films the signed-in member saved, most recently added first. */
export function WatchlistPage() {
  usePageTitle('Watchlist');
  const query = useInfiniteQuery(watchlistQueryOptions);
  const movies = pagedItems(query.data);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { listRef, noteRemoval } = useFocusAfterRemoval(
    movies.map((movie) => movie.id),
    headingRef,
  );

  return (
    <section className="grid gap-6">
      <div className="grid gap-1">
        <PageHeading ref={headingRef}>Your watchlist</PageHeading>
        {query.data && movies.length > 0 && (
          <p className="tnum text-muted-foreground">
            {numberFormat.format(pagedTotal(query.data))}{' '}
            {pagedTotal(query.data) === 1 ? 'film' : 'films'} saved
          </p>
        )}
      </div>

      {query.isPending ? (
        <LoadingRegion label="Loading your watchlist…">
          <div className={gridClasses}>
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="aspect-[2/3] w-full" />
            ))}
          </div>
        </LoadingRegion>
      ) : query.isError && movies.length === 0 ? (
        <ErrorState
          title="Your watchlist could not load"
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      ) : movies.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="Your watchlist is empty"
          description="Save films from the catalog with the Watchlist button, and they wait for you here."
          action={
            <Button asChild>
              <Link to="/">Browse the catalog</Link>
            </Button>
          }
        />
      ) : (
        <ul ref={listRef} className={gridClasses}>
          {movies.map((movie, index) => (
            <li key={movie.id}>
              <MovieCard
                movie={toMovieCardData(movie)}
                priority={index < 6}
                actions={
                  <WatchlistButton
                    movieId={movie.id}
                    inWatchlist={movie.inWatchlist}
                    size="sm"
                    onToggle={(inWatchlist) => {
                      if (!inWatchlist) noteRemoval(movie.id, index);
                    }}
                  />
                }
              />
            </li>
          ))}
        </ul>
      )}

      {query.isFetchNextPageError && (
        <ErrorState
          size="inline"
          title="More films could not load"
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
            {query.isFetchingNextPage ? 'Loading…' : 'Load more films'}
          </Button>
        </div>
      )}
    </section>
  );
}
