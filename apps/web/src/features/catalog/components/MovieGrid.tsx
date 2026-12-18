import { memo, type CSSProperties } from 'react';
import { toMovieCardData } from '@/api/mappers';
import type { MovieSummary } from '@/api/types';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Skeleton } from '@/components/ui/skeleton';
import { WatchlistButton } from '@/features/engagement';
import { useViewTransition } from '@/lib/motion';
import { CATALOG_PAGE_SIZE } from '../api';
import { MovieCard } from './MovieCard';

/**
 * Columns follow the width the grid gets (container queries), not the window: 2 on a phone,
 * up to 7 on a wide screen, also when the filter sidebar takes its share.
 */
const gridClasses =
  'grid grid-cols-2 gap-x-4 gap-y-8 @md:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @5xl:grid-cols-6 @[68rem]:grid-cols-7';

/** Cards in the first row or so: their posters load at once instead of lazily. */
const PRIORITY_CARDS = 4;

interface MovieGridProps {
  movies: readonly MovieSummary[];
  /** Shows a watchlist toggle on each card (for signed-in viewers). */
  showWatchlist: boolean;
}

export function MovieGrid({ movies, showWatchlist }: MovieGridProps) {
  const viewTransition = useViewTransition();

  return (
    <div className="@container">
      <ul className={gridClasses}>
        {movies.map((movie, index) => (
          <MovieGridItem
            key={movie.id}
            movie={movie}
            index={index}
            showWatchlist={showWatchlist}
            viewTransition={viewTransition}
          />
        ))}
      </ul>
    </div>
  );
}

interface MovieGridItemProps {
  movie: MovieSummary;
  index: number;
  showWatchlist: boolean;
  viewTransition: boolean;
}

/**
 * Memoized: React Query keeps the film objects of loaded pages identical, so loading page 20
 * renders its 24 new cards instead of all 480.
 */
const MovieGridItem = memo(function MovieGridItem({
  movie,
  index,
  showWatchlist,
  viewTransition,
}: MovieGridItemProps) {
  return (
    <li
      className="card-motion motion-reveal"
      // New pages rise in one card after another; each page restarts the count.
      style={{ '--reveal-index': index % CATALOG_PAGE_SIZE } as CSSProperties}
    >
      <MovieCard
        movie={toMovieCardData(movie)}
        priority={index < PRIORITY_CARDS}
        viewTransition={viewTransition}
        actions={
          showWatchlist ? (
            <WatchlistButton movieId={movie.id} inWatchlist={movie.inWatchlist} size="sm" />
          ) : undefined
        }
      />
    </li>
  );
});

/** Placeholders shaped like cards (same columns, 2:3 posters), so nothing moves on arrival. */
export function MovieGridSkeleton({ count = CATALOG_PAGE_SIZE }: { count?: number }) {
  return (
    <LoadingRegion label="Loading films…" className="@container">
      <div className={gridClasses}>
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="grid content-start gap-2.5">
            <Skeleton className="aspect-[2/3] w-full" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
