// Who may see, edit, delete and moderate a review. Pure functions of the caller and the review, so
// that the rules live in one place and are unit-tested as a table; ReviewsService applies them.
import { hasRole, type AuthUser } from '../../common/auth/auth-user.js';
import type { ReviewStatus } from '../../common/domain.js';

/** The signed-in caller as far as the rules are concerned (an AuthUser fits). */
export type Viewer = Pick<AuthUser, 'id' | 'role'>;

/** What the rules need to know about a review. */
export interface ReviewFacts {
  authorId: number;
  status: ReviewStatus;
}

/** Editors and admins moderate: they see hidden reviews, hide and show them, and delete any. */
export function canModerate(viewer: Viewer): boolean {
  return hasRole(viewer.role, 'editor');
}

/** Which hidden reviews a caller may see, in a shape a repository can turn into a WHERE clause. */
export interface HiddenReviewAccess {
  /** Every hidden review (moderators). */
  all: boolean;
  /** Also the hidden reviews written by this user: the caller's own. Null for anonymous callers. */
  authorId: number | null;
}

/**
 * The visibility rule for lists. Visible reviews are public; a hidden review is shown to its author
 * (so the UI can say it was hidden by a moderator) and to moderators. `canSeeReview` is defined
 * through this function, so a list and a single review can never disagree.
 */
export function hiddenReviewAccess(viewer: Viewer | null): HiddenReviewAccess {
  if (viewer === null) {
    return { all: false, authorId: null };
  }
  return { all: canModerate(viewer), authorId: viewer.id };
}

export function canSeeReview(viewer: Viewer | null, review: ReviewFacts): boolean {
  if (review.status === 'visible') {
    return true;
  }
  const access = hiddenReviewAccess(viewer);
  return access.all || access.authorId === review.authorId;
}

/**
 * Only the author rewrites a review, whatever its status (editing a hidden review keeps it hidden).
 * Moderators may hide or delete other people's words, never change them.
 */
export function canEditReview(viewer: Viewer, review: ReviewFacts): boolean {
  return viewer.id === review.authorId;
}

export function canDeleteReview(viewer: Viewer, review: ReviewFacts): boolean {
  return viewer.id === review.authorId || canModerate(viewer);
}
