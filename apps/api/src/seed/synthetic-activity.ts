/**
 * SYNTHETIC DEMO DATA. The public sources (Wikidata, Wikipedia) have no ratings or reviews, so the
 * seeder invents them for the demo critic accounts: sorting and filtering by rating would be
 * meaningless on an unrated catalogue. Nothing here reflects anyone's real opinion of a film.
 *
 * Pure and deterministic: every movie's activity comes from a small PRNG seeded by its Wikidata
 * id, so the same snapshot always produces the same ratings and reviews, whatever the order the
 * movies are processed in.
 */

/** The parts of a snapshot movie that drive its synthetic activity. */
export interface ActivityMovie {
  wikidataId: string;
  /** Wikipedia sitelink count. */
  popularity: number;
}

export interface SyntheticRating {
  /** 0-based index into the critic accounts. */
  criticIndex: number;
  score: number;
}

export interface SyntheticReview {
  criticIndex: number;
  body: string;
}

export interface MovieActivity {
  ratings: SyntheticRating[];
  reviews: SyntheticReview[];
}

export const MIN_RATINGS_PER_MOVIE = 3;
export const MAX_RATINGS_PER_MOVIE = 25;
export const MIN_MEAN_SCORE = 5.5;
export const MAX_MEAN_SCORE = 9;

/** Only the most popular films get sample reviews, one or two each. */
export const REVIEWED_MOVIE_COUNT = 40;

// The snapshot's sitelink counts run from 30 (the builder's floor) to about 170. Films at or
// above the upper bound count as the most popular.
const POPULARITY_FLOOR = 30;
const POPULARITY_CEILING = 150;

/** Sample reviews for a critic who scored the film 7 or more. */
export const FAVOURABLE_REVIEWS = [
  'A classic that rewards a second viewing.',
  'Beautifully made, and it holds up well.',
  'Strong performances carry it from start to finish.',
  'Worth seeing on the biggest screen you can find.',
  'Confident direction, and the pacing never drags.',
  'Memorable for its look as much as for its story.',
  'An easy recommendation for a film night.',
  'It earns its reputation.',
  'Still feels fresh years later.',
  'A well-told story with a satisfying ending.',
] as const;

/** Sample reviews for a critic who scored the film 6 or less. */
export const MIXED_REVIEWS = [
  'Some great moments, but it runs a little long.',
  'Interesting ideas, uneven execution.',
  'Not quite for me, but I can see the appeal.',
  'Good in parts; the second half loses momentum.',
  'Well acted, though the story felt familiar.',
] as const;

const FAVOURABLE_SCORE = 7;

/** mulberry32: a tiny, fast 32-bit PRNG. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 32-bit FNV-1a hash of a string: turns a Wikidata id into a PRNG seed. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 0 for the least popular films, 1 for the most popular. */
function popularityShare(popularity: number): number {
  return clamp((popularity - POPULARITY_FLOOR) / (POPULARITY_CEILING - POPULARITY_FLOOR), 0, 1);
}

/** `count` distinct integers from 0 to n - 1, in random order (partial Fisher-Yates shuffle). */
function pickDistinct(random: () => number, n: number, count: number): number[] {
  const pool = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (n - i));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, count);
}

function generateRatings(
  movie: ActivityMovie,
  random: () => number,
  criticCount: number,
): SyntheticRating[] {
  const share = popularityShare(movie.popularity);
  // 3 to 8 ratings for the least popular films, 20 to 25 for the most popular.
  const count = clamp(
    Math.round(MIN_RATINGS_PER_MOVIE + share * 17 + random() * 5),
    MIN_RATINGS_PER_MOVIE,
    Math.min(MAX_RATINGS_PER_MOVIE, criticCount),
  );
  // About 5.8 to 8.4 with popularity, plus or minus 0.8 of noise.
  const mean = clamp(5.8 + share * 2.6 + (random() - 0.5) * 1.6, MIN_MEAN_SCORE, MAX_MEAN_SCORE);

  return pickDistinct(random, criticCount, count).map((criticIndex) => {
    // Triangular noise from -2.5 to 2.5: most critics land near the mean.
    const noise = (random() + random() - 1) * 2.5;
    return { criticIndex, score: clamp(Math.round(mean + noise), 1, 10) };
  });
}

/** One or two of the movie's raters write a review that matches their score. */
function generateReviews(ratings: SyntheticRating[], random: () => number): SyntheticReview[] {
  const reviewCount = random() < 0.5 ? 1 : 2;
  const used = new Set<string>();
  return ratings.slice(0, reviewCount).map(({ criticIndex, score }) => {
    const pool = score >= FAVOURABLE_SCORE ? FAVOURABLE_REVIEWS : MIXED_REVIEWS;
    let index = Math.floor(random() * pool.length);
    if (used.has(pool[index]!)) {
      index = (index + 1) % pool.length;
    }
    const body = pool[index]!;
    used.add(body);
    return { criticIndex, body };
  });
}

/** Wikidata ids of the `count` most popular movies (ties: lower Q-number first). */
export function mostPopular(movies: readonly ActivityMovie[], count: number): Set<string> {
  const ranked = [...movies].sort(
    (a, b) =>
      b.popularity - a.popularity || Number(a.wikidataId.slice(1)) - Number(b.wikidataId.slice(1)),
  );
  return new Set(ranked.slice(0, count).map((movie) => movie.wikidataId));
}

/**
 * Synthetic ratings and reviews for every movie of a snapshot, keyed by Wikidata id. Pass the
 * whole snapshot even when only some of its movies are being inserted: which films get reviews
 * depends on their popularity rank within it.
 */
export function generateActivity(
  movies: readonly ActivityMovie[],
  criticCount: number,
): Map<string, MovieActivity> {
  if (criticCount < MIN_RATINGS_PER_MOVIE) {
    throw new Error(`At least ${MIN_RATINGS_PER_MOVIE} critics are needed`);
  }
  const reviewed = mostPopular(movies, REVIEWED_MOVIE_COUNT);
  const activity = new Map<string, MovieActivity>();
  for (const movie of movies) {
    const random = mulberry32(hashString(movie.wikidataId));
    const ratings = generateRatings(movie, random, criticCount);
    const reviews = reviewed.has(movie.wikidataId) ? generateReviews(ratings, random) : [];
    activity.set(movie.wikidataId, { ratings, reviews });
  }
  return activity;
}
