import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { DatabaseService } from '../../db/database.service.js';
import { movies, watchlistItems } from '../../db/schema.js';
import type { KeysetCursor } from '../movies/keyset-cursor.js';

export interface WatchlistEntry {
  movieId: number;
  /** When the movie was added, in unix milliseconds: the keyset sort value. */
  addedAt: number;
}

/**
 * Watchlist rows are kept when their movie is soft-deleted, so restoring the movie brings it
 * back; every read joins movies and skips deleted ones.
 */
@Injectable()
export class WatchlistRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Adds the movie; a movie already on the list keeps its original date (idempotent). */
  add(userId: number, movieId: number, now: Date): void {
    this.database.db
      .insert(watchlistItems)
      .values({ userId, movieId, createdAt: now })
      .onConflictDoNothing()
      .run();
  }

  remove(userId: number, movieId: number): void {
    this.database.db
      .delete(watchlistItems)
      .where(and(eq(watchlistItems.userId, userId), eq(watchlistItems.movieId, movieId)))
      .run();
  }

  /**
   * `limit + 1` entries after the cursor, most recently added first, ties broken by movie id in
   * the same direction: the watchlist_items_user_created_idx (user_id, created_at, movie_id)
   * index returns them in that order.
   */
  page(userId: number, after: KeysetCursor | null, limit: number): WatchlistEntry[] {
    const rows = this.database.db
      .select({ movieId: watchlistItems.movieId, addedAt: watchlistItems.createdAt })
      .from(watchlistItems)
      .innerJoin(movies, eq(movies.id, watchlistItems.movieId))
      .where(
        and(
          eq(watchlistItems.userId, userId),
          isNull(movies.deletedAt),
          after
            ? sql`(${watchlistItems.createdAt}, ${watchlistItems.movieId}) < (${after.value}, ${after.id})`
            : undefined,
        ),
      )
      .orderBy(desc(watchlistItems.createdAt), desc(watchlistItems.movieId))
      .limit(limit + 1)
      .all();
    return rows.map((row) => ({ movieId: row.movieId, addedAt: row.addedAt.getTime() }));
  }

  /** Entries whose movie is not deleted. */
  count(userId: number): number {
    const row = this.database.db
      .select({ total: count() })
      .from(watchlistItems)
      .innerJoin(movies, eq(movies.id, watchlistItems.movieId))
      .where(and(eq(watchlistItems.userId, userId), isNull(movies.deletedAt)))
      .get();
    return row?.total ?? 0;
  }
}
