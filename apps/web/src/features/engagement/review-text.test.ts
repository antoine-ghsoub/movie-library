import { describe, expect, it } from 'vitest';
import { countReviewCharacters } from './review-text';

describe('countReviewCharacters', () => {
  it('counts code points, as the API does', () => {
    expect(countReviewCharacters('abc')).toBe(3);
    expect(countReviewCharacters('😀')).toBe(1);
    // A heart with its variation selector is two code points.
    expect(countReviewCharacters('❤️')).toBe(2);
  });

  it('ignores the spaces the API trims', () => {
    expect(countReviewCharacters('  hi \n')).toBe(2);
    expect(countReviewCharacters('   ')).toBe(0);
  });
});
