// STUB from the web foundation: the catalog feature replaces this component's body.
// The props below are a frozen contract: other features (watchlist page, ...) already use them.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PosterImage } from '@/components/media/PosterImage';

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
}

export function MovieCard({ movie, priority = false, actions }: MovieCardProps) {
  return (
    <article className="grid gap-2">
      <Link to={`/movies/${movie.id}`} className="grid gap-2 rounded-md">
        <PosterImage
          title={movie.title}
          year={movie.year}
          src={movie.posterUrl}
          priority={priority}
        />
        <span className="font-medium leading-snug">{movie.title}</span>
      </Link>
      <span className="tnum text-sm text-muted-foreground">{movie.year}</span>
      {actions}
    </article>
  );
}
