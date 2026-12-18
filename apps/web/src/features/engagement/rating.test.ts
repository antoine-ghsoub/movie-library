import { describe, expect, it } from 'vitest';
import { withMyRating } from './rating';

describe('withMyRating', () => {
  const rated = { ratingAvg: 8.1, ratingCount: 12, myRating: null };

  it('adds a first score to the average', () => {
    expect(withMyRating(rated, 7)).toEqual({ ratingAvg: 8, ratingCount: 13, myRating: 7 });
  });

  it('replaces an earlier score without changing the count', () => {
    expect(withMyRating({ ...rated, myRating: 7 }, 9)).toEqual({
      ratingAvg: 8.3,
      ratingCount: 12,
      myRating: 9,
    });
  });

  it('takes a removed score out of the average', () => {
    expect(withMyRating({ ...rated, myRating: 7 }, null)).toEqual({
      ratingAvg: 8.2,
      ratingCount: 11,
      myRating: null,
    });
  });

  it('goes back to no ratings when the only one is removed', () => {
    expect(withMyRating({ ratingAvg: 6, ratingCount: 1, myRating: 6 }, null)).toEqual({
      ratingAvg: 0,
      ratingCount: 0,
      myRating: null,
    });
  });

  it('starts a film with no ratings at the chosen score', () => {
    expect(withMyRating({ ratingAvg: 0, ratingCount: 0, myRating: null }, 4)).toEqual({
      ratingAvg: 4,
      ratingCount: 1,
      myRating: 4,
    });
  });

  it('changes nothing when the score is the same', () => {
    expect(withMyRating({ ...rated, myRating: 7 }, 7)).toEqual({ ...rated, myRating: 7 });
  });
});
