import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { GenreSlug, Role } from '../../common/domain.js';
import { DatabaseService } from '../../db/database.service.js';
import {
  genres,
  movieCredits,
  movieGenres,
  movies,
  people,
  ratings,
  reviews,
  users,
  watchlistItems,
} from '../../db/schema.js';

export interface StatsTotals {
  movies: number;
  deletedMovies: number;
  people: number;
  users: number;
  ratings: number;
  reviews: number;
  hiddenReviews: number;
  watchlistItems: number;
}

export interface MovieCountRow {
  id: number;
  title: string;
  year: number;
  count: number;
}

export interface TopRatedRow {
  id: number;
  title: string;
  year: number;
  ratingAvg: number;
  ratingCount: number;
}

/** Join condition to the movies that are not soft-deleted: deleted movies count nowhere. */
const liveMovie = (movieId: AnySQLiteColumn) =>
  and(eq(movies.id, movieId), isNull(movies.deletedAt));

// The genre slugs in the database are the reference rows of GENRES (migration 0002_genres).
type GenreCountRow = { name: string; slug: GenreSlug; count: number };
type MovieGenreRow = { movieId: number; slug: GenreSlug };

/**
 * Queries of the admin dashboard and the export. Each statistic is one aggregate query; the export
 * reads each table once.
 */
@Injectable()
export class AdminRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  totals(): StatsTotals {
    // One statement with a scalar subquery per figure, so the totals are one consistent read.
    return this.db.get<StatsTotals>(sql`
      select
        (select count(*) from movies where deleted_at is null) as movies,
        (select count(*) from movies where deleted_at is not null) as deletedMovies,
        (select count(*) from people) as people,
        (select count(*) from users) as users,
        (select count(*) from ratings r
           join movies m on m.id = r.movie_id and m.deleted_at is null) as ratings,
        (select count(*) from reviews v
           join movies m on m.id = v.movie_id and m.deleted_at is null) as reviews,
        (select count(*) from reviews v
           join movies m on m.id = v.movie_id and m.deleted_at is null
           where v.status = 'hidden') as hiddenReviews,
        (select count(*) from watchlist_items w
           join movies m on m.id = w.movie_id and m.deleted_at is null) as watchlistItems
    `);
  }

  usersByRole(): { role: Role; count: number }[] {
    return this.db
      .select({ role: users.role, count: count() })
      .from(users)
      .groupBy(users.role)
      .all();
  }

  /** Every genre, including those without movies. */
  moviesPerGenre(): GenreCountRow[] {
    return this.db
      .select({ name: genres.name, slug: genres.slug, count: count(movies.id) })
      .from(genres)
      .leftJoin(movieGenres, eq(movieGenres.genreId, genres.id))
      .leftJoin(movies, liveMovie(movieGenres.movieId))
      .groupBy(genres.id)
      .orderBy(asc(genres.name))
      .all() as GenreCountRow[];
  }

  /** Decades that have movies, oldest first. */
  moviesPerDecade(): { decade: number; count: number }[] {
    const decade = sql<number>`(${movies.year} / 10) * 10`;
    return this.db
      .select({ decade, count: count() })
      .from(movies)
      .where(isNull(movies.deletedAt))
      .groupBy(decade)
      .orderBy(asc(decade))
      .all();
  }

  /** Scores that have ratings. */
  ratingsPerScore(): { score: number; count: number }[] {
    return this.db
      .select({ score: ratings.score, count: count() })
      .from(ratings)
      .innerJoin(movies, liveMovie(ratings.movieId))
      .groupBy(ratings.score)
      .all();
  }

  topRated(minRatings: number, limit: number): TopRatedRow[] {
    return this.db
      .select({
        id: movies.id,
        title: movies.title,
        year: movies.year,
        ratingAvg: movies.ratingAvg,
        ratingCount: movies.ratingCount,
      })
      .from(movies)
      .where(and(isNull(movies.deletedAt), gte(movies.ratingCount, minRatings)))
      .orderBy(desc(movies.ratingAvg), desc(movies.ratingCount), asc(movies.id))
      .limit(limit)
      .all();
  }

  mostWatchlisted(limit: number): MovieCountRow[] {
    return this.db
      .select({ id: movies.id, title: movies.title, year: movies.year, count: count() })
      .from(watchlistItems)
      .innerJoin(movies, liveMovie(watchlistItems.movieId))
      .groupBy(movies.id)
      .orderBy(desc(count()), asc(movies.id))
      .limit(limit)
      .all();
  }

  // ---- Export: one query per table, in id order ----

  exportMovies() {
    return this.db.select().from(movies).orderBy(asc(movies.id)).all();
  }

  exportMovieGenres(): MovieGenreRow[] {
    return this.db
      .select({ movieId: movieGenres.movieId, slug: genres.slug })
      .from(movieGenres)
      .innerJoin(genres, eq(genres.id, movieGenres.genreId))
      .orderBy(asc(movieGenres.movieId), asc(genres.name))
      .all() as MovieGenreRow[];
  }

  exportCredits() {
    return this.db
      .select()
      .from(movieCredits)
      .orderBy(asc(movieCredits.movieId), asc(movieCredits.role), asc(movieCredits.position))
      .all();
  }

  exportPeople() {
    return this.db.select().from(people).orderBy(asc(people.id)).all();
  }

  /** Users without e-mail addresses or password hashes: the export may travel over plain HTTP. */
  exportUsers() {
    return this.db
      .select({
        id: users.id,
        displayName: users.displayName,
        role: users.role,
        isDemo: users.isDemo,
      })
      .from(users)
      .orderBy(asc(users.id))
      .all();
  }

  exportRatings() {
    return this.db.select().from(ratings).orderBy(asc(ratings.movieId), asc(ratings.userId)).all();
  }

  exportReviews() {
    return this.db.select().from(reviews).orderBy(asc(reviews.id)).all();
  }

  exportWatchlistItems() {
    return this.db
      .select()
      .from(watchlistItems)
      .orderBy(asc(watchlistItems.userId), asc(watchlistItems.movieId))
      .all();
  }
}
