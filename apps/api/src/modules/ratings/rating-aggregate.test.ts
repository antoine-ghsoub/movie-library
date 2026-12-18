import { describe, expect, it } from 'vitest';
import { roundRatingAvg } from './rating-aggregate.js';

describe('roundRatingAvg', () => {
  it.each([
    [0, 0],
    [1, 1],
    [10, 10],
    [23 / 3, 7.7],
    [22 / 3, 7.3],
    [29 / 4, 7.3], // 7.25 rounds half up
    [7.24, 7.2],
  ])('rounds %d to %d', (average, expected) => {
    expect(roundRatingAvg(average)).toBe(expected);
  });
});
