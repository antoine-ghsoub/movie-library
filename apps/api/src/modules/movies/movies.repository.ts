import { Injectable } from '@nestjs/common';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { CreditRole, GenreSlug, PosterLicense } from '../../common/domain.js';
import type { DbExecutor } from '../../db/connection.js';
import { DatabaseService } from '../../db/database.service.js';
import { buildPeopleText } from '../../db/people-text.js';
import {
  genres,
  movieCredits,
  movieGenres,
  movies,
  people,
  ratings,
  reviews,
  watchlistItems,
  type MovieRow,
} from '../../db/schema.js';
import type { HiddenReviewAccess } from '../reviews/reviews.policy.js';
import { visibleWith } from '../reviews/reviews.repository.js';
import type { MovieListFilters, MovieListPlan } from './movie-list-plan.js';
import { buildCountQuery, buildPageQuery } from './movie-list-sql.js';

/** A movie as stored, deleted or not. */
export type MovieRecord = MovieRow;

/** The movie columns a list card shows (genres and directors are loaded separately). */
export interface MovieCardRow {
  id: number;
  title: string;
  year: number;
  runtimeMinutes: number | null;
  posterUrl: string | null;
  ratingAvg: number;
  ratingCount: number;
}

/** A card plus the value of its sort column, for the keyset cursor. */
export interface MovieListRow extends MovieCardRow {
  sortValue: number | string;
}

export interface PersonRef {
  id: number;
  name: string;
}

export interface GenreRef {
  name: string;
  slug: GenreSlug;
}

/** The movie columns an editor sets. */
export interface EditableMovieColumns {
  title: string;
  originalTitle: string | null;
  year: number;
  runtimeMinutes: number | null;
  overview: string;
  posterUrl: string | null;
  language: string | null;
  country: string | null;
}

export interface NewMovieValues extends EditableMovieColumns {
  createdAt: Date;
  updatedAt: Date;
}

export type MovieColumnChanges = Partial<EditableMovieColumns> & {
  posterLicense?: PosterLicense | null;
  posterWidth?: number | null;
  posterHeight?: number | null;
  updatedAt: Date;
};

const CARD_COLUMNS = {
  id: movies.id,
  title: movies.title,
  year: movies.year,
  runtimeMinutes: movies.runtimeMinutes,
  posterUrl: movies.posterUrl,
  ratingAvg: movies.ratingAvg,
  ratingCount: movies.ratingCount,
};

/** Groups rows by movie id, keeping their order. */
function groupByMovie<T extends { movieId: number }, V>(
  rows: readonly T[],
  toValue: (row: T) => V,
): Map<number, V[]> {
  const groups = new Map<number, V[]>();
  for (const row of rows) {
    const group = groups.get(row.movieId);
    if (group) {
      group.push(toValue(row));
    } else {
      groups.set(row.movieId, [toValue(row)]);
    }
  }
  return groups;
}

/**
 * All SQL of the movies feature. Writes take the caller's transaction (`tx`), because the
 * service groups several of them with an audit entry; the reads a save needs accept it too.
 */
@Injectable()
export class MoviesRepository {
  constructor(private readonly database: DatabaseService) {}

  // --- Lists -------------------------------------------------------------------------------

  /** One page of `GET /movies` (limit + 1 rows). Raw SQL: see movie-list-sql.ts. */
  listPage(plan: MovieListPlan): MovieListRow[] {
    const query = buildPageQuery(plan);
    return this.database.sqlite.prepare(query.sql).all(...query.params) as MovieListRow[];
  }

  /** Number of movies matching the filters, across all pages. */
  countMatching(filters: MovieListFilters): number {
    const query = buildCountQuery(filters);
    const row = this.database.sqlite.prepare(query.sql).get(...query.params) as { total: number };
    return row.total;
  }

  /** Cards of the given movies that are not deleted, in no particular order. */
  cardsByIds(ids: readonly number[]): MovieCardRow[] {
    if (ids.length === 0) {
      return [];
    }
    return this.database.db
      .select(CARD_COLUMNS)
      .from(movies)
      .where(and(inArray(movies.id, [...ids]), isNull(movies.deletedAt)))
      .all();
  }

  /** Genres of each movie, by name. One query for all the ids. */
  genresByMovie(
    ids: readonly number[],
    executor: DbExecutor = this.database.db,
  ): Map<number, GenreRef[]> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = executor
      .select({ movieId: movieGenres.movieId, name: genres.name, slug: genres.slug })
      .from(movieGenres)
      .innerJoin(genres, eq(genres.id, movieGenres.genreId))
      .where(inArray(movieGenres.movieId, [...ids]))
      .orderBy(movieGenres.movieId, genres.name)
      .all();
    return groupByMovie(rows, ({ name, slug }) => ({ name, slug: slug as GenreSlug }));
  }

  /** Directors or cast of each movie, in credit order. One query for all the ids. */
  creditsByMovie(
    ids: readonly number[],
    role: CreditRole,
    executor: DbExecutor = this.database.db,
  ): Map<number, PersonRef[]> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = executor
      .select({ movieId: movieCredits.movieId, id: people.id, name: people.name })
      .from(movieCredits)
      .innerJoin(people, eq(people.id, movieCredits.personId))
      .where(and(eq(movieCredits.role, role), inArray(movieCredits.movieId, [...ids])))
      .orderBy(movieCredits.movieId, movieCredits.position)
      .all();
    return groupByMovie(rows, ({ id, name }) => ({ id, name }));
  }

  /** Which of the given movies are on the user's watchlist. */
  watchlistedIds(userId: number, ids: readonly number[]): Set<number> {
    if (ids.length === 0) {
      return new Set();
    }
    const rows = this.database.db
      .select({ movieId: watchlistItems.movieId })
      .from(watchlistItems)
      .where(and(eq(watchlistItems.userId, userId), inArray(watchlistItems.movieId, [...ids])))
      .all();
    return new Set(rows.map((row) => row.movieId));
  }

  // --- One movie ---------------------------------------------------------------------------

  findById(id: number, executor: DbExecutor = this.database.db): MovieRecord | undefined {
    return executor.select().from(movies).where(eq(movies.id, id)).get();
  }

  isActive(id: number): boolean {
    const row = this.database.db
      .select({ id: movies.id })
      .from(movies)
      .where(and(eq(movies.id, id), isNull(movies.deletedAt)))
      .get();
    return row !== undefined;
  }

  /** The user's score for the movie, or null when they have not rated it. */
  scoreOf(userId: number, movieId: number): number | null {
    const row = this.database.db
      .select({ score: ratings.score })
      .from(ratings)
      .where(and(eq(ratings.userId, userId), eq(ratings.movieId, movieId)))
      .get();
    return row?.score ?? null;
  }

  /** The movie's reviews that `access` lets the caller see, as the review list counts them. */
  reviewCount(movieId: number, access: HiddenReviewAccess): number {
    const row = this.database.db
      .select({ total: count() })
      .from(reviews)
      .where(and(eq(reviews.movieId, movieId), visibleWith(access)))
      .get();
    return row?.total ?? 0;
  }

  // --- People, for credits -----------------------------------------------------------------

  findPersonById(tx: DbExecutor, id: number): PersonRef | undefined {
    return tx
      .select({ id: people.id, name: people.name })
      .from(people)
      .where(eq(people.id, id))
      .get();
  }

  /**
   * The person with this name, ignoring case (SQLite NOCASE: ASCII letters), using the
   * people_name_idx index. With several namesakes, the oldest row wins.
   */
  findPersonByName(tx: DbExecutor, name: string): PersonRef | undefined {
    return tx
      .select({ id: people.id, name: people.name })
      .from(people)
      .where(sql`${people.name} = ${name} COLLATE NOCASE`)
      .orderBy(people.id)
      .limit(1)
      .get();
  }

  insertPerson(tx: DbExecutor, name: string): PersonRef {
    return tx.insert(people).values({ name }).returning({ id: people.id, name: people.name }).get();
  }

  // --- Writes ------------------------------------------------------------------------------

  insertMovie(tx: DbExecutor, values: NewMovieValues): number {
    return tx.insert(movies).values(values).returning({ id: movies.id }).get().id;
  }

  updateMovie(tx: DbExecutor, id: number, changes: MovieColumnChanges): void {
    tx.update(movies).set(changes).where(eq(movies.id, id)).run();
  }

  /** Replaces the movie's genres. The slugs are known to exist (validated by the DTO). */
  replaceGenres(tx: DbExecutor, movieId: number, slugs: readonly GenreSlug[]): void {
    tx.delete(movieGenres).where(eq(movieGenres.movieId, movieId)).run();
    const genreRows = tx
      .select({ id: genres.id })
      .from(genres)
      .where(inArray(genres.slug, [...slugs]))
      .all();
    tx.insert(movieGenres)
      .values(genreRows.map((genre) => ({ movieId, genreId: genre.id })))
      .run();
  }

  /**
   * Replaces the movie's directors and cast (positions follow the array order) and rewrites
   * people_text from the same lists, in the caller's transaction: the FTS update trigger then
   * re-indexes the names, and search can never disagree with the credits.
   */
  writeCredits(
    tx: DbExecutor,
    movieId: number,
    credits: { directors: readonly PersonRef[]; cast: readonly PersonRef[] },
    now: Date,
  ): void {
    const { directors, cast } = credits;
    tx.delete(movieCredits).where(eq(movieCredits.movieId, movieId)).run();
    const rows = [
      ...directors.map((person, position) => ({ person, role: 'director' as const, position })),
      ...cast.map((person, position) => ({ person, role: 'cast' as const, position })),
    ];
    if (rows.length > 0) {
      tx.insert(movieCredits)
        .values(
          rows.map(({ person, role, position }) => ({
            movieId,
            personId: person.id,
            role,
            position,
          })),
        )
        .run();
    }
    const peopleText = buildPeopleText(
      directors.map((person) => person.name),
      cast.map((person) => person.name),
    );
    // updatedAt is set explicitly: Drizzle's $onUpdate would otherwise stamp a later "now".
    tx.update(movies).set({ peopleText, updatedAt: now }).where(eq(movies.id, movieId)).run();
  }

  /** Soft delete. False when the movie does not exist or is already deleted. */
  softDelete(tx: DbExecutor, id: number, now: Date): boolean {
    const result = tx
      .update(movies)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(movies.id, id), isNull(movies.deletedAt)))
      .run();
    return result.changes > 0;
  }

  /** Undoes a soft delete. */
  restore(tx: DbExecutor, id: number, now: Date): void {
    tx.update(movies).set({ deletedAt: null, updatedAt: now }).where(eq(movies.id, id)).run();
  }
}
