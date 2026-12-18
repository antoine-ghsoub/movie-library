/**
 * Drizzle schema: the single description of the SQLite tables.
 *
 * Seam for a later move to Postgres: only repository classes (in the feature modules), the DB
 * module, the seeder and the test factories import this file or Drizzle. Controllers, services
 * and DTOs work with plain objects, so swapping the database means rewriting the repositories,
 * this schema and the migrations, and nothing else.
 *
 * Conventions:
 * - Integer primary keys. AUTOINCREMENT on tables the audit log points at, so a deleted row's id
 *   is never reused for a different row.
 * - Timestamps are unix milliseconds (Drizzle maps them to Date). Defaults are computed by SQLite
 *   so that raw SQL inserts get them too.
 * - Every fixed value set has a CHECK constraint, and NOT NULL is the default.
 * - CHECK constraints name columns bare (`year`, not `${t.year}`): drizzle-kit would qualify
 *   them as "movies"."year", which breaks when it rebuilds a table under a temporary name.
 *
 * Tables are not declared `STRICT`: drizzle-kit cannot express it, and the table rebuilds it
 * generates for some ALTERs would silently drop it. The CHECK constraints give the same guarantees
 * where they matter.
 *
 * Migrations are generated from this file (`pnpm --filter @movielib/api db:generate`); the FTS5
 * index and the genre rows are hand-written migrations (see migrations/).
 */
import { relations, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { CREDIT_ROLES, POSTER_LICENSES, REVIEW_STATUSES, ROLES } from '../common/domain.js';

/** SQLite expression for "now" in unix milliseconds. */
const nowMs = sql`(cast(unixepoch('subsec') * 1000 as integer))`;

const createdAt = () => integer('created_at', { mode: 'timestamp_ms' }).notNull().default(nowMs);
const updatedAt = () =>
  integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(nowMs)
    .$onUpdate(() => new Date());

/** `IN (...)` list for a CHECK constraint, built from one of the constant arrays. */
function oneOf(values: readonly string[]) {
  return sql.raw(values.map((value) => `'${value}'`).join(', '));
}

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    // Stored lower-cased (the DTOs normalise it), which makes the unique index case-insensitive.
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ROLES }).notNull().default('member'),
    isDemo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
    disabledAt: integer('disabled_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    index('users_role_idx').on(t.role, t.id),
    check('users_email_lowercase', sql`email = lower(email)`),
    check('users_display_name_length', sql`length(display_name) between 1 and 50`),
    check('users_role_check', sql`role in (${oneOf(ROLES)})`),
    check('users_is_demo_check', sql`is_demo in (0, 1)`),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: integer('id').primaryKey(),
    // SHA-256 of the cookie token, hex. The token itself is never stored.
    tokenHash: text('token_hash').notNull(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull().default(nowMs),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

export const movies = sqliteTable(
  'movies',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    originalTitle: text('original_title'),
    year: integer('year').notNull(),
    runtimeMinutes: integer('runtime_minutes'),
    overview: text('overview').notNull(),
    posterUrl: text('poster_url'),
    posterWidth: integer('poster_width'),
    posterHeight: integer('poster_height'),
    posterLicense: text('poster_license', { enum: POSTER_LICENSES }),
    language: text('language'),
    country: text('country'),
    imdbId: text('imdb_id'),
    // Idempotent seed key: the seeder upserts on it.
    wikidataId: text('wikidata_id'),
    wikipediaUrl: text('wikipedia_url'),
    // The seed stores the Wikipedia sitelink count: a stable, keyless popularity signal.
    popularity: integer('popularity').notNull().default(0),
    // Aggregates of `ratings`, updated in the same transaction as every rating change.
    ratingAvg: real('rating_avg').notNull().default(0),
    ratingCount: integer('rating_count').notNull().default(0),
    // Director and cast names, space-separated, for full-text search. Maintained by the movies
    // repository in the same transaction as the credits (see db/people-text.ts).
    peopleText: text('people_text').notNull().default(''),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    // Soft delete: non-null hides the movie everywhere except from admins (restore is possible).
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('movies_wikidata_id_unique').on(t.wikidataId),
    // One index per keyset sort: (sort column, id).
    index('movies_popularity_idx').on(t.popularity, t.id),
    index('movies_year_idx').on(t.year, t.id),
    index('movies_title_idx').on(sql`${t.title} collate nocase`, t.id),
    index('movies_rating_idx').on(t.ratingAvg, t.id),
    index('movies_created_idx').on(t.createdAt, t.id),
    index('movies_language_idx').on(t.language),
    check('movies_title_length', sql`length(title) between 1 and 200`),
    check('movies_year_range', sql`year between 1888 and 2100`),
    check('movies_runtime_positive', sql`runtime_minutes is null or runtime_minutes > 0`),
    check(
      'movies_poster_license_check',
      sql`poster_license is null or poster_license in (${oneOf(POSTER_LICENSES)})`,
    ),
    check('movies_popularity_check', sql`popularity >= 0`),
    check('movies_rating_avg_range', sql`rating_avg between 0 and 10`),
    check('movies_rating_count_check', sql`rating_count >= 0`),
  ],
);

export const people = sqliteTable(
  'people',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    wikidataId: text('wikidata_id'),
  },
  (t) => [
    uniqueIndex('people_wikidata_id_unique').on(t.wikidataId),
    index('people_name_idx').on(sql`${t.name} collate nocase`),
    check('people_name_length', sql`length(name) between 1 and 200`),
  ],
);

export const movieCredits = sqliteTable(
  'movie_credits',
  {
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    role: text('role', { enum: CREDIT_ROLES }).notNull(),
    // Billing order within the role, starting at 0.
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.movieId, t.role, t.position] }),
    uniqueIndex('movie_credits_person_once').on(t.movieId, t.role, t.personId),
    index('movie_credits_person_idx').on(t.personId, t.role),
    check('movie_credits_role_check', sql`role in (${oneOf(CREDIT_ROLES)})`),
    check('movie_credits_position_check', sql`position >= 0`),
  ],
);

export const genres = sqliteTable(
  'genres',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
  },
  (t) => [
    uniqueIndex('genres_name_unique').on(t.name),
    uniqueIndex('genres_slug_unique').on(t.slug),
  ],
);

export const movieGenres = sqliteTable(
  'movie_genres',
  {
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    genreId: integer('genre_id')
      .notNull()
      .references(() => genres.id),
  },
  (t) => [
    primaryKey({ columns: [t.movieId, t.genreId] }),
    index('movie_genres_genre_idx').on(t.genreId, t.movieId),
  ],
);

export const watchlistItems = sqliteTable(
  'watchlist_items',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.movieId] }),
    // Keyset order of "my watchlist": most recently added first.
    index('watchlist_items_user_created_idx').on(t.userId, t.createdAt, t.movieId),
    index('watchlist_items_movie_idx').on(t.movieId),
  ],
);

export const ratings = sqliteTable(
  'ratings',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.movieId] }),
    index('ratings_movie_idx').on(t.movieId),
    check('ratings_score_range', sql`score between 1 and 10`),
  ],
);

export const reviews = sqliteTable(
  'reviews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    status: text('status', { enum: REVIEW_STATUSES }).notNull().default('visible'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One review per user per movie.
    uniqueIndex('reviews_user_movie_unique').on(t.userId, t.movieId),
    index('reviews_movie_created_idx').on(t.movieId, t.createdAt, t.id),
    index('reviews_status_created_idx').on(t.status, t.createdAt, t.id),
    check('reviews_body_length', sql`length(body) between 1 and 4000`),
    check('reviews_status_check', sql`status in (${oneOf(REVIEW_STATUSES)})`),
  ],
);

/** Field-level diff stored with an audit entry: `{ title: { from: 'Old', to: 'New' } }`. */
export type AuditDiff = Record<string, { from: unknown; to: unknown }>;

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    createdAt: createdAt(),
    // Null for actions taken by the system (seed, startup tasks), or once the actor is deleted.
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    // Dotted verb, for example `movie.update`, `review.hide`, `user.role_change`.
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id'),
    diff: text('diff', { mode: 'json' }).$type<AuditDiff>(),
    requestId: text('request_id'),
  },
  (t) => [
    index('audit_log_actor_idx').on(t.actorId, t.id),
    index('audit_log_action_idx').on(t.action, t.id),
    index('audit_log_entity_idx').on(t.entityType, t.entityId),
  ],
);

/** Small key/value store for application state, for example the seed version. */
export const appMeta = sqliteTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: updatedAt(),
});

// Relations for Drizzle's relational queries (`db.query.movies.findFirst({ with: ... })`).
// They add no SQL constraints; the foreign keys above do that.
export const moviesRelations = relations(movies, ({ many }) => ({
  credits: many(movieCredits),
  genres: many(movieGenres),
  reviews: many(reviews),
}));

export const peopleRelations = relations(people, ({ many }) => ({
  credits: many(movieCredits),
}));

export const movieCreditsRelations = relations(movieCredits, ({ one }) => ({
  movie: one(movies, { fields: [movieCredits.movieId], references: [movies.id] }),
  person: one(people, { fields: [movieCredits.personId], references: [people.id] }),
}));

export const genresRelations = relations(genres, ({ many }) => ({
  movies: many(movieGenres),
}));

export const movieGenresRelations = relations(movieGenres, ({ one }) => ({
  movie: one(movies, { fields: [movieGenres.movieId], references: [movies.id] }),
  genre: one(genres, { fields: [movieGenres.genreId], references: [genres.id] }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  movie: one(movies, { fields: [reviews.movieId], references: [movies.id] }),
  author: one(users, { fields: [reviews.userId], references: [users.id] }),
}));

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type MovieRow = typeof movies.$inferSelect;
export type PersonRow = typeof people.$inferSelect;
export type MovieCreditRow = typeof movieCredits.$inferSelect;
export type GenreRow = typeof genres.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type RatingRow = typeof ratings.$inferSelect;
export type AuditLogRow = typeof auditLog.$inferSelect;
