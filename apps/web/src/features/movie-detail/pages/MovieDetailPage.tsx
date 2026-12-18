import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/error';
import { describeApiError } from '@/api/problem';
import type { MovieDetail } from '@/api/types';
import { SkeletonText } from '@/components/feedback/LoadingRegion';
import { PageHeading } from '@/components/layout/PageHeading';
import { PosterImage } from '@/components/media/PosterImage';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { MovieReviews, useRatingPreview, WatchlistButton, YourRating } from '@/features/engagement';
import { MovieAdminActions } from '@/features/movie-editor';
import { useViewTransition } from '@/lib/motion';
import { usePageTitle } from '@/lib/page-title';
import { StatusPage } from '@/pages/StatusPage';
import {
  AggregateRating,
  DeletedBanner,
  GenreLinks,
  MovieCredits,
  MovieFactList,
  PosterCredit,
  SummarySource,
} from '../components/MovieFacts';
import { movieDetailQueryOptions, parseMovieId } from '../movie';
import { posterTransitionName } from '../poster-transition';

/** /movies/:id: one film with its credits, ratings, watchlist button and reviews. */
export function MovieDetailPage() {
  const id = parseMovieId(useParams().id);
  if (id === null) return <MovieNotFound />;
  // Keyed, so nothing from one film's page (an open editor, say) carries over to the next.
  return <MovieDetailLoader key={id} id={id} />;
}

function MovieDetailLoader({ id }: { id: number }) {
  const query = useQuery(movieDetailQueryOptions(id));

  if (query.data) return <MovieDetailView movie={query.data} />;
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <MovieNotFound />;
    return (
      <MovieLoadFailed
        error={query.error}
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }
  return <MovieDetailView movie={undefined} />;
}

/**
 * The page, or its skeleton while `movie` is undefined. Both render the same PageHeading at the
 * same place, so the heading the route announcer focused keeps focus when the film arrives.
 */
function MovieDetailView({ movie }: { movie: MovieDetail | undefined }) {
  usePageTitle(movie ? `${movie.title} (${movie.year})` : 'Film');
  const viewTransition = useViewTransition();

  return (
    <div className="grid gap-12">
      {movie?.deletedAt && <DeletedBanner deletedAt={movie.deletedAt} />}

      <div className="grid gap-8 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-12">
        <div className="mx-auto grid w-full max-w-56 content-start gap-2 sm:max-w-64 md:max-w-none">
          {movie ? (
            <>
              <PosterImage
                title={movie.title}
                year={movie.year}
                src={movie.posterUrl}
                priority
                width={400}
                height={600}
                // Shared with the catalog card's poster for the card-to-page transition.
                style={
                  viewTransition
                    ? { viewTransitionName: posterTransitionName(movie.id) }
                    : undefined
                }
              />
              <PosterCredit movie={movie} />
            </>
          ) : (
            <Skeleton className="aspect-[2/3] w-full" />
          )}
        </div>

        <div className="grid content-start gap-6">
          <div className="grid gap-2">
            <PageHeading>
              {movie ? (
                movie.title
              ) : (
                <>
                  <span className="sr-only">Loading film…</span>
                  <span
                    aria-hidden
                    className="block h-10 w-3/4 max-w-md rounded-md bg-muted motion-safe:animate-pulse"
                  />
                </>
              )}
            </PageHeading>
            {movie?.originalTitle && movie.originalTitle !== movie.title && (
              <p className="text-muted-foreground">Original title: {movie.originalTitle}</p>
            )}
          </div>

          {movie ? <MovieSummary movie={movie} /> : <SkeletonText lines={6} />}
        </div>
      </div>

      {movie &&
        (movie.deletedAt ? (
          <p className="text-muted-foreground">Reviews are closed while the film is deleted.</p>
        ) : (
          <MovieReviews movieId={movie.id} />
        ))}
    </div>
  );
}

function MovieSummary({ movie }: { movie: MovieDetail }) {
  const rating = useRatingPreview(movie);
  const open = movie.deletedAt === null;

  return (
    <>
      <MovieFactList movie={movie} />
      <GenreLinks genres={movie.genres} />
      <AggregateRating ratingAvg={rating.ratingAvg} ratingCount={rating.ratingCount} />

      <div className="flex flex-wrap items-center gap-2">
        {open && <WatchlistButton movieId={movie.id} inWatchlist={movie.inWatchlist} />}
        <MovieAdminActions movieId={movie.id} title={movie.title} />
      </div>

      {movie.overview && (
        <div className="grid gap-2">
          <p className="max-w-prose text-lg leading-relaxed">{movie.overview}</p>
          <SummarySource wikipediaUrl={movie.wikipediaUrl} />
        </div>
      )}

      <MovieCredits movie={movie} />

      {open && <YourRating movie={movie} />}
    </>
  );
}

function MovieNotFound() {
  return (
    <StatusPage
      eyebrow="Error 404"
      title="This film is not in the catalog"
      pageTitle="Film not found"
      actions={
        <Button asChild>
          <Link to="/">Browse the catalog</Link>
        </Button>
      }
    >
      <p>It may have been removed, or the link may be wrong.</p>
    </StatusPage>
  );
}

interface MovieLoadFailedProps {
  error: unknown;
  onRetry: () => void;
  isRetrying: boolean;
}

function MovieLoadFailed({ error, onRetry, isRetrying }: MovieLoadFailedProps) {
  return (
    <StatusPage
      eyebrow="Error"
      title="This film could not load"
      pageTitle="Film"
      actions={<Button onClick={onRetry}>{isRetrying ? 'Retrying…' : 'Try again'}</Button>}
    >
      <p role="alert">{describeApiError(error)}</p>
    </StatusPage>
  );
}
