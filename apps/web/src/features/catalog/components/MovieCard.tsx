import { useId, type ReactNode } from 'react';
import { Link, useViewTransitionState } from 'react-router';
import { PosterImage } from '@/components/media/PosterImage';
import { RatingStars } from '@/components/media/RatingStars';

/**
 * What a card needs to show one film. Features map the API's movie DTO to this shape, so the
 * card does not depend on any one endpoint.
 */
export interface MovieCardData {
  id: number;
  title: string;
  year: number;
  /** Null when the film has no poster; the card then shows a generated one. */
  posterUrl: string | null;
  /** Display names, e.g. ["Drama", "War"]. */
  genres: string[];
  /** Average from 0 to 10; null when nobody has rated the film. */
  ratingAvg: number | null;
  ratingCount: number;
  /** Null when unknown or the viewer is anonymous. */
  inWatchlist: boolean | null;
}

export interface MovieCardProps {
  movie: MovieCardData;
  /** For cards visible without scrolling: loads the poster eagerly with high priority. */
  priority?: boolean;
  /**
   * Controls rendered on the card outside its main link (a link may not contain buttons),
   * e.g. `<WatchlistButton movieId={movie.id} inWatchlist={movie.inWatchlist} size="sm" />`.
   */
  actions?: ReactNode;
  /**
   * Animate the poster into the detail page (a view transition). Pass `useViewTransition()`
   * from lib/motion.ts, called once for the whole list; it is false under reduced motion.
   */
  viewTransition?: boolean;
}

/**
 * The view-transition-name of a film's poster. The detail page gives its poster the same name,
 * so the browser morphs one into the other.
 */
export function posterTransitionName(movieId: number): string {
  return `poster-${movieId}`;
}

/** How many genres a card lists; the detail page has them all. */
const CARD_GENRES = 2;

/**
 * One film in a grid: poster and title link to the detail page; year, genres and rating below.
 * The link is named by the title alone (the poster's alt text would repeat it).
 */
export function MovieCard({
  movie,
  priority = false,
  actions,
  viewTransition = false,
}: MovieCardProps) {
  const titleId = useId();
  const to = `/movies/${movie.id}`;
  // Only the card being opened carries the name: names must be unique on the page, and every
  // named element is captured during a transition.
  const isTransitioning = useViewTransitionState(to);
  const genres = movie.genres.slice(0, CARD_GENRES).join(', ');

  return (
    <article className="group grid content-start gap-2">
      <Link
        to={to}
        viewTransition={viewTransition}
        aria-labelledby={titleId}
        className="grid gap-2.5 rounded-md"
      >
        <PosterImage
          title={movie.title}
          year={movie.year}
          src={movie.posterUrl}
          priority={priority}
          style={
            isTransitioning ? { viewTransitionName: posterTransitionName(movie.id) } : undefined
          }
        />
        <span
          id={titleId}
          className="line-clamp-2 leading-snug font-medium motion-colors group-hover:text-primary"
        >
          {movie.title}
        </span>
      </Link>
      <p className="-mt-1 text-sm text-muted-foreground">
        <span className="tnum">{movie.year}</span>
        {genres && <span> · {genres}</span>}
      </p>
      <RatingStars value={movie.ratingAvg} count={movie.ratingCount} />
      {actions}
    </article>
  );
}
