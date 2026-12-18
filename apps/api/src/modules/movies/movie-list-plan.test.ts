import { describe, expect, it } from 'vitest';
import { ProblemException } from '../../common/http/problem.exception.js';
import { encodeCursor } from '../../common/pagination/cursor.js';
import { MovieListQueryDto } from './dto/movie-filters.dto.js';
import { planMovieList } from './movie-list-plan.js';

const query = (fields: Partial<MovieListQueryDto>) =>
  Object.assign(new MovieListQueryDto(), fields);

function problemOf(run: () => unknown): ProblemException {
  try {
    run();
  } catch (error) {
    if (error instanceof ProblemException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a ProblemException');
}

describe('planMovieList', () => {
  it('defaults to popular without a search text and to relevance with one', () => {
    expect(planMovieList(query({})).sort).toBe('popular');
    expect(planMovieList(query({ q: 'blade runner' })).sort).toBe('relevance');
    expect(planMovieList(query({ q: 'blade', sort: '-year' })).sort).toBe('-year');
  });

  it('turns q into a safe MATCH expression, and unsearchable text into no filter', () => {
    expect(planMovieList(query({ q: 'Blade runn' })).filters.match).toBe('"Blade" "runn"*');
    expect(planMovieList(query({ q: '***' })).filters.match).toBeNull();
    expect(planMovieList(query({ q: '***' })).sort).toBe('popular');
  });

  it('refuses relevance without a search text, on the sort field', () => {
    for (const fields of [{ sort: 'relevance' as const }, { sort: 'relevance' as const, q: '"' }]) {
      const problem = problemOf(() => planMovieList(query(fields)));

      expect(problem.getStatus()).toBe(400);
      expect(problem.errors).toEqual([
        { path: 'sort', message: 'sort "relevance" needs a search text in q' },
      ]);
    }
  });

  it('copies the filters and removes repeated genres', () => {
    const plan = planMovieList(
      query({
        genre: ['drama', 'war', 'drama'],
        yearFrom: 1990,
        runtimeMax: 120,
        minRating: 7.5,
        language: 'English',
        person: 31,
      }),
    );

    expect(plan.filters).toEqual({
      match: null,
      genres: ['drama', 'war'],
      yearFrom: 1990,
      yearTo: undefined,
      runtimeMin: undefined,
      runtimeMax: 120,
      minRating: 7.5,
      language: 'English',
      personId: 31,
    });
    expect(plan.limit).toBe(24);
    expect(plan.after).toBeNull();
  });

  it('decodes a cursor issued for the same sort', () => {
    const cursor = encodeCursor({ sort: 'title', value: 'Alien', id: 7 });

    expect(planMovieList(query({ sort: 'title', cursor })).after).toEqual({
      sort: 'title',
      value: 'Alien',
      id: 7,
    });
  });

  it.each([
    ['another sort', { sort: 'year' as const }, encodeCursor({ sort: '-year', value: 1, id: 1 })],
    [
      'a string for a number',
      { sort: 'year' as const },
      encodeCursor({ sort: 'year', value: '1999', id: 1 }),
    ],
    [
      'a number for a title',
      { sort: 'title' as const },
      encodeCursor({ sort: 'title', value: 3, id: 1 }),
    ],
    ['a null value', {}, encodeCursor({ sort: 'popular', value: null, id: 1 })],
    ['garbage', {}, 'not-a-cursor'],
  ])('rejects a cursor with %s', (_label, fields, cursor) => {
    const problem = problemOf(() => planMovieList(query({ ...fields, cursor })));

    expect(problem.getStatus()).toBe(400);
    expect(problem.errors?.map((error) => error.path)).toEqual(['cursor']);
  });
});
