import type { ReactNode } from 'react';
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
 * One film in a grid: poster, title, year, genres and rating; the whole card opens the detail
 * page. Only the title is the link, so the link's name is the title and nothing else (WCAG 2.5.3
 * Label in Name); its ::after covers the card, so a click anywhere on the card follows it and the
 * focus ring goes around the whole card. Actions sit above that layer and stay clickable.
 */
export function MovieCard({
  movie,
  priority = false,
  actions,
  viewTransition = false,
}: MovieCardProps) {
  const to = `/movies/${movie.id}`;
  // Only the card being opened carries the name: names must be unique on the page, and every
  // named element is captured during a transition.
  const isTransitioning = useViewTransitionState(to);
  const genres = movie.genres.slice(0, CARD_GENRES).join(', ');

  return (
    <article className="group relative grid content-start gap-2">
      <div className="grid gap-2.5">
        <PosterImage
          title={movie.title}
          year={movie.year}
          src={movie.posterUrl}
          priority={priority}
          style={
            isTransitioning ? { viewTransitionName: posterTransitionName(movie.id) } : undefined
          }
        />
        <Link
          to={to}
          viewTransition={viewTransition}
          className="line-clamp-2 leading-snug font-medium motion-colors group-hover:text-primary focus-visible:outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring"
        >
          {movie.title}
        </Link>
      </div>
      <p className="-mt-1 text-sm text-muted-foreground">
        <span className="tnum">{movie.year}</span>
        {genres && <span> · {genres}</span>}
      </p>
      <RatingStars value={movie.ratingAvg} count={movie.ratingCount} />
      {actions && <div className="relative z-10">{actions}</div>}
    </article>
  );
}
