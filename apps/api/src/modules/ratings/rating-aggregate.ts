/** A movie's rating aggregates as stored in `movies.rating_avg` and `movies.rating_count`. */
export interface RatingAggregate {
  /** Mean score at full precision; 0 when the movie has no ratings. */
  ratingAvg: number;
  ratingCount: number;
}

/**
 * Rounds a stored average for API responses: 7.666… becomes 7.7.
 *
 * The database keeps the full-precision mean (as the `createRating` test factory does), so that
 * sorting by rating compares exact values. The `minRating` filter compares this rounded value,
 * computed the same way in SQL (DISPLAYED_RATING in movies/movie-list-sql.ts): change both together.
 */
export function roundRatingAvg(average: number): number {
  return Math.round(average * 10) / 10;
}
