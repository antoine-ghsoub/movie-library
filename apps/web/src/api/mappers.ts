import type { MovieDetail, MovieSummary } from '@/api/types';
import type { MovieCardData } from '@/features/catalog';

/**
 * API movie (a list item, or a detail when a page has one) to the MovieCard seam's data.
 * The API reports 0 for an unrated film; the card shows "No ratings yet" instead.
 */
export function toMovieCardData(movie: MovieSummary | MovieDetail): MovieCardData {
  return {
    id: movie.id,
    title: movie.title,
    year: movie.year,
    posterUrl: movie.posterUrl,
    genres: movie.genres.map((genre) => genre.name),
    ratingAvg: movie.ratingCount === 0 ? null : movie.ratingAvg,
    ratingCount: movie.ratingCount,
    inWatchlist: movie.inWatchlist,
  };
}
