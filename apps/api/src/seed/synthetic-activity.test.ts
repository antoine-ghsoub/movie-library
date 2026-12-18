import { describe, expect, it } from 'vitest';
import { CRITIC_COUNT } from './demo-accounts.js';
import { loadBundledSnapshot } from './seed-snapshot.js';
import {
  FAVOURABLE_REVIEWS,
  generateActivity,
  hashString,
  MAX_RATINGS_PER_MOVIE,
  MIN_RATINGS_PER_MOVIE,
  MIXED_REVIEWS,
  mostPopular,
  mulberry32,
  REVIEWED_MOVIE_COUNT,
  type ActivityMovie,
  type MovieActivity,
} from './synthetic-activity.js';

const snapshotMovies: ActivityMovie[] = loadBundledSnapshot().movies.map((movie) => ({
  wikidataId: movie.id,
  popularity: movie.sitelinks,
}));

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const meanScore = (activity: MovieActivity) =>
  average(activity.ratings.map((rating) => rating.score));

describe('mulberry32 and hashString', () => {
  it('produce the same sequence for the same seed, in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const values = Array.from({ length: 1000 }, () => a());
    expect(values).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(values[0]);
  });

  it('hashString is 32-bit FNV-1a', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('Q595')).not.toBe(hashString('Q596'));
  });
});

describe('generateActivity', () => {
  const activity = generateActivity(snapshotMovies, CRITIC_COUNT);

  it('is deterministic and does not depend on the order of the movies', () => {
    const reversed = generateActivity([...snapshotMovies].reverse(), CRITIC_COUNT);
    expect(generateActivity(snapshotMovies, CRITIC_COUNT)).toEqual(activity);
    for (const movie of snapshotMovies) {
      expect(reversed.get(movie.wikidataId)).toEqual(activity.get(movie.wikidataId));
    }
  });

  it('gives each movie 3 to 25 ratings by distinct critics, scores 1 to 10', () => {
    expect(activity.size).toBe(snapshotMovies.length);
    for (const { ratings } of activity.values()) {
      expect(ratings.length).toBeGreaterThanOrEqual(MIN_RATINGS_PER_MOVIE);
      expect(ratings.length).toBeLessThanOrEqual(MAX_RATINGS_PER_MOVIE);
      const critics = ratings.map((rating) => rating.criticIndex);
      expect(new Set(critics).size).toBe(critics.length);
      for (const { criticIndex, score } of ratings) {
        expect(
          Number.isInteger(criticIndex) && criticIndex >= 0 && criticIndex < CRITIC_COUNT,
        ).toBe(true);
        expect(Number.isInteger(score) && score >= 1 && score <= 10).toBe(true);
      }
    }
  });

  it('rates popular films more often and higher, with a plausible spread', () => {
    const ranked = [...snapshotMovies].sort((a, b) => a.popularity - b.popularity);
    const quarter = Math.floor(ranked.length / 4);
    const bottom = ranked.slice(0, quarter).map((movie) => activity.get(movie.wikidataId)!);
    const top = ranked.slice(-quarter).map((movie) => activity.get(movie.wikidataId)!);

    expect(average(top.map((a) => a.ratings.length))).toBeGreaterThan(
      average(bottom.map((a) => a.ratings.length)) + 4,
    );
    expect(average(top.map(meanScore))).toBeGreaterThan(average(bottom.map(meanScore)) + 0.5);

    const means = [...activity.values()].map(meanScore);
    expect(average(means)).toBeGreaterThan(6);
    expect(average(means)).toBeLessThan(8);
    expect(Math.min(...means)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...means)).toBeLessThanOrEqual(9.5);
    // Not every film gets the same score: the rating sort must have something to sort.
    expect(new Set(means.map((mean) => mean.toFixed(1))).size).toBeGreaterThan(20);
  });

  it('writes one or two reviews for each of the 40 most popular films only', () => {
    const reviewed = mostPopular(snapshotMovies, REVIEWED_MOVIE_COUNT);
    expect(reviewed.size).toBe(REVIEWED_MOVIE_COUNT);

    for (const [wikidataId, { ratings, reviews }] of activity) {
      if (!reviewed.has(wikidataId)) {
        expect(reviews).toEqual([]);
        continue;
      }
      expect(reviews.length === 1 || reviews.length === 2).toBe(true);
      expect(new Set(reviews.map((review) => review.body)).size).toBe(reviews.length);
      for (const review of reviews) {
        const rating = ratings.find((r) => r.criticIndex === review.criticIndex);
        expect(rating).toBeDefined();
        const pool: readonly string[] = rating!.score >= 7 ? FAVOURABLE_REVIEWS : MIXED_REVIEWS;
        expect(pool).toContain(review.body);
      }
    }
  });

  it('ranks popularity ties by the lower Wikidata number', () => {
    const tied = [
      { wikidataId: 'Q30', popularity: 50 },
      { wikidataId: 'Q4', popularity: 50 },
      { wikidataId: 'Q100', popularity: 90 },
    ];
    expect([...mostPopular(tied, 2)]).toEqual(['Q100', 'Q4']);
  });

  it('needs at least as many critics as the minimum number of ratings', () => {
    expect(() => generateActivity(snapshotMovies, 2)).toThrow('At least 3 critics');
  });
});
