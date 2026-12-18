import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { SEED_VERSION_KEY, type CreditRole, type Role } from '../common/domain.js';
import type { AppTransaction, DbExecutor } from '../db/connection.js';
import { DatabaseService } from '../db/database.service.js';
import { buildPeopleText } from '../db/people-text.js';
import {
  appMeta,
  genres,
  movieCredits,
  movieGenres,
  movies,
  people,
  ratings,
  reviews,
  sessions,
  users,
  watchlistItems,
} from '../db/schema.js';
import type { SnapshotMovie, SnapshotPerson } from './seed-snapshot.js';

export interface DemoAccountRow {
  id: number;
  email: string;
  passwordHash: string;
}

export interface NewDemoAccount {
  email: string;
  displayName: string;
  passwordHash: string;
  role: Role;
  disabledAt: Date | null;
}

export interface NewRating {
  userId: number;
  movieId: number;
  score: number;
}

export interface NewReview {
  userId: number;
  movieId: number;
  body: string;
}

export interface InsertedCatalog {
  /** Database id of every inserted movie, by Wikidata id. */
  movieIds: Map<string, number>;
  peopleInserted: number;
}

/** Drops repeated people within one credit role; the schema allows a person once per role. */
function uniquePeople(list: readonly SnapshotPerson[]): SnapshotPerson[] {
  const seen = new Set<string>();
  return list.filter((person) => {
    if (seen.has(person.id)) {
      return false;
    }
    seen.add(person.id);
    return true;
  });
}

/**
 * Database access of the seeder. Every write method takes the caller's transaction: SeedService
 * runs a whole seed (accounts, catalog, synthetic activity, version) as one transaction.
 *
 * The bulk inserts use prepared statements with placeholders: SQL is built and compiled once per
 * table, then executed per row, which better-sqlite3 does in microseconds.
 */
@Injectable()
export class SeedRepository {
  constructor(private readonly database: DatabaseService) {}

  /** The demo accounts (is_demo set) among the given e-mail addresses. */
  findDemoAccounts(
    emails: readonly string[],
    executor: DbExecutor = this.database.db,
  ): DemoAccountRow[] {
    return executor
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(and(inArray(users.email, [...emails]), eq(users.isDemo, true)))
      .all();
  }

  /** Inserts the accounts; an e-mail address that is already taken is skipped. */
  insertDemoAccounts(tx: AppTransaction, accounts: readonly NewDemoAccount[]): number {
    if (accounts.length === 0) {
      return 0;
    }
    return tx
      .insert(users)
      .values(accounts.map((account) => ({ ...account, isDemo: true })))
      .onConflictDoNothing({ target: users.email })
      .run().changes;
  }

  setPasswordHash(tx: AppTransaction, userId: number, passwordHash: string): void {
    tx.update(users).set({ passwordHash }).where(eq(users.id, userId)).run();
  }

  readSeedVersion(executor: DbExecutor = this.database.db): string | null {
    const row = executor
      .select({ value: appMeta.value })
      .from(appMeta)
      .where(eq(appMeta.key, SEED_VERSION_KEY))
      .get();
    return row?.value ?? null;
  }

  writeSeedVersion(tx: AppTransaction, version: string): void {
    tx.insert(appMeta)
      .values({ key: SEED_VERSION_KEY, value: version })
      .onConflictDoUpdate({ target: appMeta.key, set: { value: version, updatedAt: new Date() } })
      .run();
  }

  /** Wikidata ids of every movie row, soft-deleted ones included. */
  findMovieKeys(tx: AppTransaction): Set<string> {
    const rows = tx
      .select({ wikidataId: movies.wikidataId })
      .from(movies)
      .where(isNotNull(movies.wikidataId))
      .all();
    return new Set(rows.map((row) => row.wikidataId as string));
  }

  /**
   * Inserts the movies with their genres and credits. People are matched on their Wikidata id and
   * created when missing; existing people rows are never changed.
   */
  insertCatalog(tx: AppTransaction, snapshotMovies: readonly SnapshotMovie[]): InsertedCatalog {
    const genreIds = new Map(
      tx
        .select({ id: genres.id, name: genres.name })
        .from(genres)
        .all()
        .map((genre) => [genre.name, genre.id]),
    );
    const personIds = new Map(
      tx
        .select({ id: people.id, wikidataId: people.wikidataId })
        .from(people)
        .where(isNotNull(people.wikidataId))
        .all()
        .map((person) => [person.wikidataId as string, person.id]),
    );

    const insertPerson = tx
      .insert(people)
      .values({ name: sql.placeholder('name'), wikidataId: sql.placeholder('wikidataId') })
      .returning({ id: people.id })
      .prepare();
    const insertMovie = tx
      .insert(movies)
      .values({
        title: sql.placeholder('title'),
        year: sql.placeholder('year'),
        runtimeMinutes: sql.placeholder('runtimeMinutes'),
        overview: sql.placeholder('overview'),
        posterUrl: sql.placeholder('posterUrl'),
        posterWidth: sql.placeholder('posterWidth'),
        posterHeight: sql.placeholder('posterHeight'),
        posterLicense: sql.placeholder('posterLicense'),
        language: sql.placeholder('language'),
        country: sql.placeholder('country'),
        imdbId: sql.placeholder('imdbId'),
        wikidataId: sql.placeholder('wikidataId'),
        wikipediaUrl: sql.placeholder('wikipediaUrl'),
        popularity: sql.placeholder('popularity'),
        peopleText: sql.placeholder('peopleText'),
      })
      .returning({ id: movies.id })
      .prepare();
    const insertGenre = tx
      .insert(movieGenres)
      .values({ movieId: sql.placeholder('movieId'), genreId: sql.placeholder('genreId') })
      .prepare();
    const insertCredit = tx
      .insert(movieCredits)
      .values({
        movieId: sql.placeholder('movieId'),
        personId: sql.placeholder('personId'),
        role: sql.placeholder('role'),
        position: sql.placeholder('position'),
      })
      .prepare();

    let peopleInserted = 0;
    const personId = (person: SnapshotPerson): number => {
      let id = personIds.get(person.id);
      if (id === undefined) {
        id = insertPerson.get({ name: person.name, wikidataId: person.id })!.id;
        personIds.set(person.id, id);
        peopleInserted++;
      }
      return id;
    };

    const movieIds = new Map<string, number>();
    for (const movie of snapshotMovies) {
      const directors = uniquePeople(movie.directors);
      const cast = uniquePeople(movie.cast);
      const { id: movieId } = insertMovie.get({
        title: movie.title,
        year: movie.year,
        runtimeMinutes: movie.runtimeMinutes,
        overview: movie.overview,
        posterUrl: movie.poster?.url ?? null,
        posterWidth: movie.poster?.width ?? null,
        posterHeight: movie.poster?.height ?? null,
        posterLicense: movie.poster?.license ?? null,
        language: movie.languages[0] ?? null,
        country: movie.countries[0] ?? null,
        imdbId: movie.imdbId,
        wikidataId: movie.id,
        wikipediaUrl: movie.wikipediaUrl,
        popularity: movie.sitelinks,
        peopleText: buildPeopleText(
          directors.map((person) => person.name),
          cast.map((person) => person.name),
        ),
      })!;
      movieIds.set(movie.id, movieId);

      for (const name of movie.genres) {
        const genreId = genreIds.get(name);
        if (genreId === undefined) {
          throw new Error(`Unknown genre "${name}" in the seed snapshot`);
        }
        insertGenre.run({ movieId, genreId });
      }

      const credits: [CreditRole, SnapshotPerson[]][] = [
        ['director', directors],
        ['cast', cast],
      ];
      for (const [role, list] of credits) {
        list.forEach((person, position) => {
          insertCredit.run({ movieId, personId: personId(person), role, position });
        });
      }
    }
    return { movieIds, peopleInserted };
  }

  insertRatings(tx: AppTransaction, rows: readonly NewRating[]): void {
    const insert = tx
      .insert(ratings)
      .values({
        userId: sql.placeholder('userId'),
        movieId: sql.placeholder('movieId'),
        score: sql.placeholder('score'),
      })
      .prepare();
    for (const { userId, movieId, score } of rows) {
      insert.run({ userId, movieId, score });
    }
  }

  insertReviews(tx: AppTransaction, rows: readonly NewReview[]): void {
    const insert = tx
      .insert(reviews)
      .values({
        userId: sql.placeholder('userId'),
        movieId: sql.placeholder('movieId'),
        body: sql.placeholder('body'),
      })
      .prepare();
    for (const { userId, movieId, body } of rows) {
      insert.run({ userId, movieId, body });
    }
  }

  /** Recomputes rating_avg and rating_count from `ratings`, as the ratings module does. */
  refreshRatingAggregates(tx: AppTransaction, movieIds: readonly number[]): void {
    if (movieIds.length === 0) {
      return;
    }
    tx.update(movies)
      .set({
        ratingCount: sql`(select count(*) from ${ratings} where ${ratings.movieId} = ${movies.id})`,
        ratingAvg: sql`coalesce((select avg(${ratings.score}) from ${ratings} where ${ratings.movieId} = ${movies.id}), 0)`,
        // Ratings are not an edit of the movie, as in RatingsRepository: without this, Drizzle's
        // $onUpdate would stamp updated_at and every seeded movie would look edited.
        updatedAt: sql`${movies.updatedAt}`,
      })
      .where(inArray(movies.id, [...movieIds]))
      .run();
  }

  /**
   * Deletes the catalog, all user activity and the seed version, every session except those of
   * `keepUserId`, and every account that is neither a demo account, an admin nor `keepUserId`.
   * The audit log is kept.
   */
  deleteDemoContent(tx: AppTransaction, keepUserId: number): void {
    tx.delete(watchlistItems).run();
    tx.delete(ratings).run();
    tx.delete(reviews).run();
    tx.delete(movieCredits).run();
    tx.delete(movieGenres).run();
    tx.delete(movies).run();
    tx.delete(people).run();
    tx.delete(sessions).where(ne(sessions.userId, keepUserId)).run();
    tx.delete(users)
      .where(and(eq(users.isDemo, false), ne(users.role, 'admin'), ne(users.id, keepUserId)))
      .run();
    tx.delete(appMeta).where(eq(appMeta.key, SEED_VERSION_KEY)).run();
  }
}
