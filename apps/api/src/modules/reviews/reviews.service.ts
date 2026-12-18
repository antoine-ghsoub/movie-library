import { ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { ReviewStatus } from '../../common/domain.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { isUniqueViolation } from '../../common/http/to-problem.js';
import { decodeCursor } from '../../common/pagination/cursor.js';
import { buildPage, type PageQueryDto } from '../../common/pagination/page.js';
import type { AppTransaction } from '../../db/connection.js';
import { DatabaseService } from '../../db/database.service.js';
import type {
  ModerationQueryDto,
  ModerationReviewDto,
  ModerationReviewPage,
  ReviewDto,
  ReviewPage,
} from './dto/review.dto.js';
import {
  canDeleteReview,
  canEditReview,
  canSeeReview,
  hiddenReviewAccess,
  type Viewer,
} from './reviews.policy.js';
import {
  ReviewsRepository,
  type ModerationReviewRecord,
  type ReviewPosition,
  type ReviewRecord,
} from './reviews.repository.js';

/** Sort key stamped into the cursors of both review lists, which are newest first. */
const NEWEST_FIRST = '-created';

function positionOf(record: ReviewRecord) {
  return { value: record.createdAt.getTime(), id: record.id };
}

/** Reads a list cursor. Its value must be a creation time in milliseconds. */
function readCursor(raw: string | undefined): ReviewPosition | null {
  if (raw === undefined) {
    return null;
  }
  const { value, id } = decodeCursor(raw, NEWEST_FIRST);
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ProblemException({
      status: HttpStatus.BAD_REQUEST,
      detail: 'The cursor is not valid for this list. Load the list again from the first page.',
      errors: [{ path: 'cursor', message: 'cursor is malformed' }],
    });
  }
  return { createdAtMs: value, id };
}

function toReviewDto(record: ReviewRecord, viewer: Viewer | null): ReviewDto {
  return {
    id: record.id,
    body: record.body,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    author: { id: record.authorId, displayName: record.authorName },
    authorScore: record.authorScore,
    isMine: viewer !== null && viewer.id === record.authorId,
  };
}

function toModerationReviewDto(
  record: ModerationReviewRecord,
  viewer: Viewer,
): ModerationReviewDto {
  return {
    ...toReviewDto(record, viewer),
    movie: { id: record.movieId, title: record.movieTitle },
  };
}

const movieNotFound = () => new NotFoundException('Movie not found.');
const reviewNotFound = () => new NotFoundException('Review not found.');

/**
 * Reviews and their moderation. Who may do what is decided by reviews.policy.ts; this service
 * applies it, writes the audit entries for moderators' actions, and maps rows to DTOs.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly reviews: ReviewsRepository,
    private readonly audit: AuditService,
  ) {}

  listForMovie(movieId: number, query: PageQueryDto, viewer: AuthUser | null): ReviewPage {
    const after = readCursor(query.cursor);
    const access = hiddenReviewAccess(viewer);
    // One transaction, so that the page and the total come from the same snapshot.
    return this.database.transaction((tx) => {
      if (!this.reviews.movieIsActive(tx, movieId)) {
        throw movieNotFound();
      }
      const rows = this.reviews.listForMovie(tx, movieId, access, {
        after,
        take: query.limit + 1,
      });
      const total = this.reviews.countForMovie(tx, movieId, access);
      const page = buildPage(rows, {
        limit: query.limit,
        total,
        sort: NEWEST_FIRST,
        keyOf: positionOf,
      });
      return { ...page, items: page.items.map((row) => toReviewDto(row, viewer)) };
    });
  }

  create(movieId: number, body: string, author: AuthUser): ReviewDto {
    return this.database.transaction((tx) => {
      if (!this.reviews.movieIsActive(tx, movieId)) {
        throw movieNotFound();
      }
      let id: number;
      try {
        id = this.reviews.insert(tx, { movieId, userId: author.id, body });
      } catch (error) {
        // The UNIQUE index on (user_id, movie_id) is the one source of truth for "one review per
        // user per movie": a check before the insert could race with a second request.
        if (isUniqueViolation(error)) {
          throw new ProblemException({
            status: HttpStatus.CONFLICT,
            detail: 'You have already reviewed this movie. Edit your review instead.',
          });
        }
        throw error;
      }
      return toReviewDto(this.findVisible(tx, id, author), author);
    });
  }

  update(id: number, body: string, user: AuthUser): ReviewDto {
    return this.database.transaction((tx) => {
      const review = this.findVisible(tx, id, user);
      if (!canEditReview(user, review)) {
        throw new ForbiddenException('Only the author can edit a review.');
      }
      // `body` is already normalised (see ReviewInputDto). Saving the same text is not an edit:
      // writing it would move updated_at, and the review would show as edited.
      if (body === review.body) {
        return toReviewDto(review, user);
      }
      this.reviews.updateBody(tx, id, body);
      return toReviewDto(this.findVisible(tx, id, user), user);
    });
  }

  delete(id: number, user: AuthUser, requestId: string): void {
    this.database.transaction((tx) => {
      const review = this.findVisible(tx, id, user);
      if (!canDeleteReview(user, review)) {
        throw new ForbiddenException('Only the author or a moderator can delete a review.');
      }
      this.reviews.delete(tx, id);
      if (review.authorId !== user.id) {
        // A moderator removed someone else's review. The entry says whose and where, not the text.
        this.audit.record(tx, {
          actor: user,
          action: 'review.delete',
          entityType: 'review',
          entityId: id,
          diff: {
            movieId: { from: review.movieId, to: null },
            authorId: { from: review.authorId, to: null },
          },
          requestId,
        });
      }
    });
  }

  /** Hides or shows a review. Setting the status it already has changes and audits nothing. */
  moderate(id: number, status: ReviewStatus, moderator: AuthUser, requestId: string): ReviewDto {
    return this.database.transaction((tx) => {
      const review = this.findVisible(tx, id, moderator);
      if (review.status === status) {
        return toReviewDto(review, moderator);
      }
      this.reviews.updateStatus(tx, id, status);
      this.audit.record(tx, {
        actor: moderator,
        action: status === 'hidden' ? 'review.hide' : 'review.show',
        entityType: 'review',
        entityId: id,
        diff: { status: { from: review.status, to: status } },
        requestId,
      });
      return toReviewDto({ ...review, status }, moderator);
    });
  }

  moderationQueue(query: ModerationQueryDto, moderator: AuthUser): ModerationReviewPage {
    const after = readCursor(query.cursor);
    return this.database.transaction((tx) => {
      const rows = this.reviews.listForModeration(tx, query.status, {
        after,
        take: query.limit + 1,
      });
      const total = this.reviews.countForModeration(tx, query.status);
      const page = buildPage(rows, {
        limit: query.limit,
        total,
        sort: NEWEST_FIRST,
        keyOf: positionOf,
      });
      return { ...page, items: page.items.map((row) => toModerationReviewDto(row, moderator)) };
    });
  }

  /**
   * The review, or a 404. A hidden review the caller may not see is reported as missing rather than
   * forbidden, so that its existence does not leak.
   */
  private findVisible(tx: AppTransaction, id: number, viewer: Viewer): ReviewRecord {
    const review = this.reviews.findById(tx, id);
    if (!review || !canSeeReview(viewer, review)) {
      throw reviewNotFound();
    }
    return review;
  }
}
