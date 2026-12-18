import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { describeRating, RatingStars, starFills } from '@/components/media/RatingStars';

describe('starFills', () => {
  it.each([
    [0, [0, 0, 0, 0, 0]],
    [7.4, [1, 1, 1, 0.5, 0]],
    [7.6, [1, 1, 1, 1, 0]],
    [1, [0.5, 0, 0, 0, 0]],
    [10, [1, 1, 1, 1, 1]],
    [12, [1, 1, 1, 1, 1]],
    [-3, [0, 0, 0, 0, 0]],
  ])('shows %d out of 10 as %j', (value, fills) => {
    expect(starFills(value)).toEqual(fills);
  });
});

describe('RatingStars', () => {
  it('is one image with a text alternative, plus the visible number', () => {
    render(<RatingStars value={7.36} count={1204} />);

    expect(
      screen.getByRole('img', { name: 'Rated 7.4 out of 10 from 1,204 ratings' }),
    ).toHaveTextContent('7.4 (1,204)');
  });

  it('says when nobody has rated yet', () => {
    render(<RatingStars value={null} count={0} />);
    expect(screen.getByRole('img', { name: 'No ratings yet' })).toHaveTextContent('No ratings');
  });

  it('uses the singular for one rating', () => {
    expect(describeRating(8, 1)).toBe('Rated 8.0 out of 10 from 1 rating');
    expect(describeRating(8)).toBe('Rated 8.0 out of 10');
  });
});
