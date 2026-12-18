import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { AdminStats } from '@/api';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Skeleton } from '@/components/ui/skeleton';
import { ChartFigure } from '@/features/admin/components/ChartFigure';
import { formatCount } from '@/features/admin/format';
import { statsQueryOptions } from '@/features/admin/queries';
import { ROLE_LABELS } from '@/lib/roles';

const linkClasses = 'font-medium text-primary underline underline-offset-4 hover:no-underline';

function Totals({ totals }: { totals: AdminStats['totals'] }) {
  const tiles: [label: string, value: number][] = [
    ['Films', totals.movies],
    ['Deleted films', totals.deletedMovies],
    ['People', totals.people],
    ['Users', totals.users],
    ['Ratings', totals.ratings],
    ['Reviews', totals.reviews],
    ['Hidden reviews', totals.hiddenReviews],
    ['Watchlist entries', totals.watchlistItems],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map(([label, value]) => (
        <div key={label} className="grid gap-1 rounded-xl border border-border bg-card p-4">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="tnum font-display text-3xl font-semibold">{formatCount(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function FilmList({
  title,
  empty,
  items,
}: {
  title: string;
  empty: string;
  items: { id: number; title: string; year: number; detail: string }[];
}) {
  return (
    <section className="grid content-start gap-3 rounded-xl border border-border bg-card p-4">
      <h4 className="font-semibold">{title}</h4>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ol className="grid list-decimal gap-2 pl-6 text-sm marker:text-muted-foreground">
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/movies/${item.id}`} className={linkClasses}>
                {item.title}
              </Link>{' '}
              <span className="text-muted-foreground">
                ({item.year}) · {item.detail}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function StatsSkeleton() {
  return (
    <LoadingRegion label="Loading the stats…">
      <div className="grid gap-3 sm:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-20" />
        ))}
      </div>
    </LoadingRegion>
  );
}

/** GET /admin/stats: totals, four charts with data tables, and the top film lists. */
export function StatsOverview() {
  const stats = useQuery(statsQueryOptions);

  if (stats.isPending) return <StatsSkeleton />;
  if (stats.isError) {
    return (
      <ErrorState
        size="inline"
        title="Could not load the stats"
        onRetry={() => void stats.refetch()}
        isRetrying={stats.isFetching}
      />
    );
  }

  const data = stats.data;
  return (
    <div className="grid gap-6">
      <Totals totals={data.totals} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartFigure
          title="Films by decade"
          categoryLabel="Decade"
          countLabel="Films"
          orientation="columns"
          data={data.moviesPerDecade.map(({ decade, count }) => ({ label: `${decade}s`, count }))}
        />
        <ChartFigure
          title="Ratings by score"
          categoryLabel="Score"
          countLabel="Ratings"
          orientation="columns"
          data={data.ratingsHistogram.map(({ score, count }) => ({ label: String(score), count }))}
        />
        <ChartFigure
          title="Films by genre"
          categoryLabel="Genre"
          countLabel="Films"
          orientation="bars"
          heightClass="h-[30rem]"
          data={data.moviesPerGenre.map(({ name, count }) => ({ label: name, count }))}
        />
        <div className="grid content-start gap-4">
          <ChartFigure
            title="Users by role"
            categoryLabel="Role"
            countLabel="Users"
            orientation="columns"
            heightClass="h-48"
            data={data.usersByRole.map(({ role, count }) => ({ label: ROLE_LABELS[role], count }))}
          />
          <FilmList
            title="Top rated"
            empty="No film has at least 3 ratings yet."
            items={data.topRated.map((movie) => ({
              ...movie,
              detail: `${movie.ratingAvg.toFixed(1)} from ${formatCount(movie.ratingCount)} ratings`,
            }))}
          />
          <FilmList
            title="Most watchlisted"
            empty="No film is on a watchlist yet."
            items={data.mostWatchlisted.map((movie) => ({
              ...movie,
              detail: `on ${formatCount(movie.count)} ${movie.count === 1 ? 'watchlist' : 'watchlists'}`,
            }))}
          />
        </div>
      </div>
    </div>
  );
}
