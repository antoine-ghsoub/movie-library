// Test data factories. They insert straight through Drizzle (no HTTP, no services), so a test
// can set up exactly the rows it needs in a few lines. All of them are synchronous.
import { hashSync } from '@node-rs/argon2';
import { eq, inArray, sql } from 'drizzle-orm';
import type { GenreSlug, ReviewStatus, Role } from '../../src/common/domain.js';
import type { AppDatabase, DbExecutor } from '../../src/db/connection.js';
import { buildPeopleText } from '../../src/db/people-text.js';
import {
  genres,
  movieCredits,
  movieGenres,
  movies,
  people,
  ratings,
  reviews,
  users,
  type MovieRow,
  type PersonRow,
  type RatingRow,
  type ReviewRow,
  type UserRow,
} from '../../src/db/schema.js';
import { TEST_HASH_OPTIONS } from './create-test-app.js';

/** Password of every factory user unless `password` is given. */
export const TEST_PASSWORD = 'test-password-123';

const ARGON2ID = 2; // see src/common/auth/password.service.ts

const hashCache = new Map<string, string>();
function testHash(password: string): string {
  let digest = hashCache.get(password);
  if (!digest) {
    digest = hashSync(password, { algorithm: ARGON2ID, ...TEST_HASH_OPTIONS });
    hashCache.set(password, digest);
  }
  return digest;
}

/** Unique suffix for e-mails and titles within a test process. */
let sequence = 0;
const nextNumber = () => ++sequence;

export interface UserOverrides {
  role?: Role;
  email?: string;
  displayName?: string;
  password?: string;
  isDemo?: boolean;
  disabled?: boolean;
}

export function createUser(db: AppDatabase, overrides: UserOverrides = {}): UserRow {
  const n = nextNumber();
  return db
    .insert(users)
    .values({
      email: (overrides.email ?? `user${n}@test.local`).toLowerCase(),
      displayName: overrides.displayName ?? `Test User ${n}`,
      passwordHash: testHash(overrides.password ?? TEST_PASSWORD),
      role: overrides.role ?? 'member',
      isDemo: overrides.isDemo ?? false,
      disabledAt: overrides.disabled ? new Date() : null,
    })
    .returning()
    .get();
}

function findOrCreatePerson(tx: DbExecutor, name: string): PersonRow {
  return (
    tx.select().from(people).where(eq(people.name, name)).get() ??
    tx.insert(people).values({ name }).returning().get()
  );
}

export type MovieOverrides = Partial<Omit<typeof movies.$inferInsert, 'id' | 'peopleText'>> & {
  /** Genre slugs. Default: `['drama']`. */
  genres?: GenreSlug[];
  /** Director names, reused when a person with that exact name exists. Default: one new name. */
  directors?: string[];
  /** Cast names in billing order. Default: none. */
  cast?: string[];
};

export interface CreatedMovie extends MovieRow {
  genreSlugs: GenreSlug[];
  directors: PersonRow[];
  cast: PersonRow[];
}

/** Inserts a movie with its genres and credits, and fills people_text like the repository does. */
export function createMovie(db: AppDatabase, overrides: MovieOverrides = {}): CreatedMovie {
  const n = nextNumber();
  const {
    genres: genreSlugs = ['drama'],
    directors: directorNames = [`Director ${n}`],
    cast: castNames = [],
    ...columns
  } = overrides;

  return db.transaction((tx) => {
    const movie = tx
      .insert(movies)
      .values({
        title: `Test Movie ${n}`,
        year: 2000,
        overview: `Overview of test movie ${n}.`,
        ...columns,
        peopleText: buildPeopleText(directorNames, castNames),
      })
      .returning()
      .get();

    const genreRows = tx.select().from(genres).where(inArray(genres.slug, genreSlugs)).all();
    if (genreRows.length !== genreSlugs.length) {
      throw new Error(`Unknown genre slug in ${genreSlugs.join(', ')}`);
    }
    tx.insert(movieGenres)
      .values(genreRows.map((genre) => ({ movieId: movie.id, genreId: genre.id })))
      .run();

    const directors = directorNames.map((name) => findOrCreatePerson(tx, name));
    const cast = castNames.map((name) => findOrCreatePerson(tx, name));
    const credits = [
      ...directors.map((person, position) => ({ person, role: 'director' as const, position })),
      ...cast.map((person, position) => ({ person, role: 'cast' as const, position })),
    ];
    if (credits.length > 0) {
      tx.insert(movieCredits)
        .values(
          credits.map(({ person, role, position }) => ({
            movieId: movie.id,
            personId: person.id,
            role,
            position,
          })),
        )
        .run();
    }

    return { ...movie, genreSlugs, directors, cast };
  });
}

export interface ReviewInput {
  movieId: number;
  userId: number;
  body?: string;
  status?: ReviewStatus;
}

export function createReview(db: AppDatabase, input: ReviewInput): ReviewRow {
  return db
    .insert(reviews)
    .values({
      movieId: input.movieId,
      userId: input.userId,
      body: input.body ?? `Review ${nextNumber()}.`,
      status: input.status ?? 'visible',
    })
    .returning()
    .get();
}

export interface RatingInput {
  movieId: number;
  userId: number;
  score: number;
}

/** Inserts or replaces a rating and recomputes the movie's rating_avg and rating_count. */
export function createRating(db: AppDatabase, input: RatingInput): RatingRow {
  return db.transaction((tx) => {
    const rating = tx
      .insert(ratings)
      .values(input)
      .onConflictDoUpdate({
        target: [ratings.userId, ratings.movieId],
        set: { score: input.score },
      })
      .returning()
      .get();
    tx.update(movies)
      .set({
        ratingCount: sql`(select count(*) from ratings where movie_id = ${input.movieId})`,
        ratingAvg: sql`coalesce((select avg(score) from ratings where movie_id = ${input.movieId}), 0)`,
        // A rating is not an edit of the movie: keep updated_at as it is, like the ratings module.
        updatedAt: sql`updated_at`,
      })
      .where(eq(movies.id, input.movieId))
      .run();
    return rating;
  });
}
