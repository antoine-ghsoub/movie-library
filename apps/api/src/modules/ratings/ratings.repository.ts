import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../db/connection.js';
import { movies, ratings } from '../../db/schema.js';
import type { RatingAggregate } from './rating-aggregate.js';

/** All database access of the ratings module. Every method runs on the caller's transaction. */
@Injectable()
export class RatingsRepository {
  /** True when the movie exists and is not soft-deleted. */
  movieIsActive(db: DbExecutor, movieId: number): boolean {
    const row = db
      .select({ id: movies.id })
      .from(movies)
      .where(and(eq(movies.id, movieId), isNull(movies.deletedAt)))
      .get();
    return row !== undefined;
  }

  /** Inserts the user's rating of a movie, or replaces the score of the existing one. */
  upsert(db: DbExecutor, rating: { userId: number; movieId: number; score: number }): void {
    db.insert(ratings)
      .values(rating)
      .onConflictDoUpdate({
        target: [ratings.userId, ratings.movieId],
        set: { score: rating.score },
      })
      .run();
  }

  /** Deletes the user's rating of a movie. Deleting a rating that does not exist is a no-op. */
  delete(db: DbExecutor, userId: number, movieId: number): void {
    db.delete(ratings)
      .where(and(eq(ratings.userId, userId), eq(ratings.movieId, movieId)))
      .run();
  }

  /**
   * Recomputes `rating_avg` and `rating_count` of a movie from the ratings table and returns the
   * stored values. Call it in the same transaction as the rating change.
   *
   * The aggregates are recomputed with COUNT and AVG over the movie's ratings rather than adjusted
   * by the one change (`avg + (new - old) / count`): incremental arithmetic accumulates
   * floating-point error and goes wrong for good after a single missed update, while a fresh
   * aggregate is always exactly what the table holds. It reads one movie's rows through
   * `ratings_movie_idx`, so it stays cheap.
   *
   * The FTS triggers do not fire: `movies_fts_after_update` watches only the text columns.
   */
  refreshAggregates(db: DbExecutor, movieId: number): RatingAggregate {
    const row = db
      .update(movies)
      .set({
        ratingCount: sql`(select count(*) from ${ratings} where ${ratings.movieId} = ${movieId})`,
        ratingAvg: sql`coalesce((select avg(${ratings.score}) from ${ratings} where ${ratings.movieId} = ${movieId}), 0)`,
        // A rating is not an edit of the movie. Without this, Drizzle's $onUpdate on the column
        // would stamp updated_at with the current time.
        updatedAt: sql`${movies.updatedAt}`,
      })
      .where(eq(movies.id, movieId))
      .returning({ ratingAvg: movies.ratingAvg, ratingCount: movies.ratingCount })
      .get();
    if (!row) {
      throw new Error(`Movie ${movieId} disappeared inside its rating transaction`);
    }
    return row;
  }
}
