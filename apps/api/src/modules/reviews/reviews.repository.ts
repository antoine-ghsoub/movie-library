import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { ReviewStatus } from '../../common/domain.js';
import type { DbExecutor } from '../../db/connection.js';
import { movies, ratings, reviews, users } from '../../db/schema.js';
import type { HiddenReviewAccess } from './reviews.policy.js';

/** A review with everything a response shows next to it. */
export interface ReviewRecord {
  id: number;
  movieId: number;
  authorId: number;
  /** The author's display name as stored, also when the account is disabled. */
  authorName: string;
  body: string;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt: Date;
  /** The author's rating of the same movie, or null. */
  authorScore: number | null;
}

export interface ModerationReviewRecord extends ReviewRecord {
  movieTitle: string;
}

/** Keyset position in newest-first order: `created_at` and id of the last row of a page. */
export interface ReviewPosition {
  createdAtMs: number;
  id: number;
}

export interface ReviewSlice {
  /** Read the rows after this position; null for the first page. */
  after: ReviewPosition | null;
  /** How many rows to read. */
  take: number;
}

const reviewColumns = {
  id: reviews.id,
  movieId: reviews.movieId,
  authorId: reviews.userId,
  authorName: users.displayName,
  body: reviews.body,
  status: reviews.status,
  createdAt: reviews.createdAt,
  updatedAt: reviews.updatedAt,
  authorScore: ratings.score,
};

/** Join condition for the author's rating of the reviewed movie. */
const authorRating = and(eq(ratings.userId, reviews.userId), eq(ratings.movieId, reviews.movieId));

/** Newest first. The id breaks ties between reviews written in the same millisecond. */
const newestFirst = [desc(reviews.createdAt), desc(reviews.id)];

/** The rows strictly after `position` in newestFirst order (a row-value comparison). */
function after(position: ReviewPosition | null): SQL | undefined {
  return position === null
    ? undefined
    : sql`(${reviews.createdAt}, ${reviews.id}) < (${position.createdAtMs}, ${position.id})`;
}

/**
 * The WHERE condition for the reviews policy's hiddenReviewAccess(). Exported for the movie
 * detail's review count, which must agree with the review list.
 */
export function visibleWith(access: HiddenReviewAccess): SQL | undefined {
  if (access.all) {
    return undefined;
  }
  const visible = eq(reviews.status, 'visible');
  return access.authorId === null ? visible : or(visible, eq(reviews.userId, access.authorId));
}

/** The moderation queue's optional status filter. */
function statusIs(status: ReviewStatus | undefined): SQL | undefined {
  return status === undefined ? undefined : eq(reviews.status, status);
}

/**
 * All database access of the reviews module. Every method runs on the caller's transaction.
 *
 * Reviews of a soft-deleted movie are left out of every read, the moderation queue included: they
 * disappear with their movie (nobody can reach them) and come back unchanged if it is restored.
 */
@Injectable()
export class ReviewsRepository {
  /** True when the movie exists and is not soft-deleted. */
  movieIsActive(db: DbExecutor, movieId: number): boolean {
    const row = db
      .select({ id: movies.id })
      .from(movies)
      .where(and(eq(movies.id, movieId), isNull(movies.deletedAt)))
      .get();
    return row !== undefined;
  }

  findById(db: DbExecutor, id: number): ReviewRecord | undefined {
    return db
      .select(reviewColumns)
      .from(reviews)
      .innerJoin(movies, eq(movies.id, reviews.movieId))
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(ratings, authorRating)
      .where(and(eq(reviews.id, id), isNull(movies.deletedAt)))
      .get();
  }

  /** A page of one movie's reviews, newest first, limited to what `access` allows. */
  listForMovie(
    db: DbExecutor,
    movieId: number,
    access: HiddenReviewAccess,
    slice: ReviewSlice,
  ): ReviewRecord[] {
    return db
      .select(reviewColumns)
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(ratings, authorRating)
      .where(and(eq(reviews.movieId, movieId), visibleWith(access), after(slice.after)))
      .orderBy(...newestFirst)
      .limit(slice.take)
      .all();
  }

  countForMovie(db: DbExecutor, movieId: number, access: HiddenReviewAccess): number {
    const row = db
      .select({ total: count() })
      .from(reviews)
      .where(and(eq(reviews.movieId, movieId), visibleWith(access)))
      .get();
    return row?.total ?? 0;
  }

  /** A page of the moderation queue: reviews of every active movie, newest first. */
  listForModeration(
    db: DbExecutor,
    status: ReviewStatus | undefined,
    slice: ReviewSlice,
  ): ModerationReviewRecord[] {
    return db
      .select({ ...reviewColumns, movieTitle: movies.title })
      .from(reviews)
      .innerJoin(movies, eq(movies.id, reviews.movieId))
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(ratings, authorRating)
      .where(and(isNull(movies.deletedAt), statusIs(status), after(slice.after)))
      .orderBy(...newestFirst)
      .limit(slice.take)
      .all();
  }

  countForModeration(db: DbExecutor, status: ReviewStatus | undefined): number {
    const row = db
      .select({ total: count() })
      .from(reviews)
      .innerJoin(movies, eq(movies.id, reviews.movieId))
      .where(and(isNull(movies.deletedAt), statusIs(status)))
      .get();
    return row?.total ?? 0;
  }

  /** Inserts a review and returns its id. Throws a UNIQUE violation if the user already has one. */
  insert(db: DbExecutor, review: { movieId: number; userId: number; body: string }): number {
    return db.insert(reviews).values(review).returning({ id: reviews.id }).get().id;
  }

  /** Replaces the text; `updated_at` moves (it tells readers the author edited the review). */
  updateBody(db: DbExecutor, id: number, body: string): void {
    db.update(reviews).set({ body }).where(eq(reviews.id, id)).run();
  }

  updateStatus(db: DbExecutor, id: number, status: ReviewStatus): void {
    db.update(reviews)
      .set({
        status,
        // Moderation is not an edit of the author's text. Without this, Drizzle's $onUpdate would
        // stamp updated_at and the review would look "edited".
        updatedAt: sql`${reviews.updatedAt}`,
      })
      .where(eq(reviews.id, id))
      .run();
  }

  delete(db: DbExecutor, id: number): void {
    db.delete(reviews).where(eq(reviews.id, id)).run();
  }
}
