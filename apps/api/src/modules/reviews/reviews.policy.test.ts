import { describe, expect, it } from 'vitest';
import type { Role, ReviewStatus } from '../../common/domain.js';
import {
  canDeleteReview,
  canEditReview,
  canModerate,
  canSeeReview,
  hiddenReviewAccess,
  type ReviewFacts,
  type Viewer,
} from './reviews.policy.js';

const CALLER_ID = 7;
const OTHER_ID = 8;

function reviewBy(isAuthor: boolean, status: ReviewStatus): ReviewFacts {
  return { authorId: isAuthor ? CALLER_ID : OTHER_ID, status };
}

describe('reviews policy', () => {
  // role, caller is the author, status -> can see, can edit, can delete
  const table: Array<[Role, boolean, ReviewStatus, boolean, boolean, boolean]> = [
    ['member', true, 'visible', true, true, true],
    ['member', true, 'hidden', true, true, true],
    ['member', false, 'visible', true, false, false],
    ['member', false, 'hidden', false, false, false],
    ['editor', true, 'visible', true, true, true],
    ['editor', true, 'hidden', true, true, true],
    ['editor', false, 'visible', true, false, true],
    ['editor', false, 'hidden', true, false, true],
    ['admin', true, 'visible', true, true, true],
    ['admin', true, 'hidden', true, true, true],
    ['admin', false, 'visible', true, false, true],
    ['admin', false, 'hidden', true, false, true],
  ];

  it.each(table)(
    '%s, author: %s, %s review -> see %s, edit %s, delete %s',
    (role, isAuthor, status, see, edit, remove) => {
      const viewer: Viewer = { id: CALLER_ID, role };
      const review = reviewBy(isAuthor, status);

      expect(canSeeReview(viewer, review)).toBe(see);
      expect(canEditReview(viewer, review)).toBe(edit);
      expect(canDeleteReview(viewer, review)).toBe(remove);
    },
  );

  it.each([
    ['visible', true],
    ['hidden', false],
  ] as const)('an anonymous caller sees a %s review: %s', (status, see) => {
    expect(canSeeReview(null, { authorId: OTHER_ID, status })).toBe(see);
  });

  it.each([
    ['member', false],
    ['editor', true],
    ['admin', true],
  ] as const)('%s can moderate: %s', (role, expected) => {
    expect(canModerate({ id: CALLER_ID, role })).toBe(expected);
  });

  it('describes the hidden reviews each caller may see', () => {
    expect(hiddenReviewAccess(null)).toEqual({ all: false, authorId: null });
    expect(hiddenReviewAccess({ id: CALLER_ID, role: 'member' })).toEqual({
      all: false,
      authorId: CALLER_ID,
    });
    expect(hiddenReviewAccess({ id: CALLER_ID, role: 'editor' })).toEqual({
      all: true,
      authorId: CALLER_ID,
    });
    expect(hiddenReviewAccess({ id: CALLER_ID, role: 'admin' })).toEqual({
      all: true,
      authorId: CALLER_ID,
    });
  });
});
