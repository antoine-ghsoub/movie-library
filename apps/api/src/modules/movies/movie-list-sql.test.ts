// The SQL text and its parameters. What the SQL returns is covered by the integration tests
// (test/movies), and how SQLite runs it by test/movies/query-plan.test.ts.
import { describe, expect, it } from 'vitest';
import type { MovieSort } from './dto/movie-filters.dto.js';
import type { MovieListFilters, MovieListPlan } from './movie-list-plan.js';
import { buildCountQuery, buildFilterConditions, buildPageQuery } from './movie-list-sql.js';

const NO_FILTERS: MovieListFilters = { match: null, genres: [] };

function plan(overrides: Partial<MovieListPlan> = {}): MovieListPlan {
  return { filters: NO_FILTERS, sort: 'popular', after: null, limit: 24, ...overrides };
}

describe('buildFilterConditions', () => {
  it('always excludes soft-deleted movies', () => {
    expect(buildFilterConditions(NO_FILTERS)).toEqual({
      sql: 'm.deleted_at IS NULL',
      params: [],
    });
  });

  it('adds one condition per filter, with the values as parameters', () => {
    const { sql, params } = buildFilterConditions({
      match: '"ignored"*', // the text filter is the matches join, not a condition
      genres: ['crime', 'drama'],
      yearFrom: 1970,
      yearTo: 1979,
      runtimeMin: 90,
      runtimeMax: 180,
      minRating: 7,
      language: 'English',
      personId: 31,
    });

    expect(sql.split(' AND m.')).toEqual([
      'm.deleted_at IS NULL',
      'id IN (SELECT mg.movie_id FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id ' +
        'WHERE g.slug IN (?, ?) GROUP BY mg.movie_id HAVING COUNT(*) = ?)',
      'year >= ?',
      'year <= ?',
      'runtime_minutes >= ?',
      'runtime_minutes <= ?',
      // The displayed one-decimal rating, as roundRatingAvg computes it.
      'rating_count > 0 AND CAST(m.rating_avg * 10 + 0.5 AS INTEGER) / 10.0 >= ?',
      'language = ? COLLATE NOCASE',
      'id IN (SELECT mc.movie_id FROM movie_credits mc WHERE mc.person_id = ?)',
    ]);
    expect(params).toEqual(['crime', 'drama', 2, 1970, 1979, 90, 180, 7, 'English', 31]);
  });
});

describe('buildPageQuery', () => {
  it.each<[MovieSort, string]>([
    ['popular', 'ORDER BY m.popularity DESC, m.id DESC'],
    ['title', 'ORDER BY m.title COLLATE NOCASE ASC, m.id ASC'],
    ['year', 'ORDER BY m.year ASC, m.id ASC'],
    ['-year', 'ORDER BY m.year DESC, m.id DESC'],
    ['-rating', 'ORDER BY m.rating_avg DESC, m.id DESC'],
    ['-created', 'ORDER BY m.created_at DESC, m.id DESC'],
  ])('orders %s by its column, then id in the same direction', (sort, orderBy) => {
    const { sql, params } = buildPageQuery(plan({ sort }));

    expect(sql).toContain(`${orderBy} LIMIT ?`);
    expect(params).toEqual([25]);
  });

  it('continues after the cursor with a row-value comparison in the sort direction', () => {
    const descending = buildPageQuery(
      plan({ sort: '-year', after: { sort: '-year', value: 1999, id: 42 } }),
    );
    const title = buildPageQuery(
      plan({ sort: 'title', after: { sort: 'title', value: 'Alien', id: 7 } }),
    );

    expect(descending.sql).toContain('AND (m.year, m.id) < (?, ?) ORDER BY');
    expect(descending.params).toEqual([1999, 42, 25]);
    // NOCASE on the bound value makes the comparison use the collation of the title index.
    expect(title.sql).toContain('AND (m.title, m.id) > (? COLLATE NOCASE, ?) ORDER BY');
    expect(title.params).toEqual(['Alien', 7, 25]);
  });

  it('joins the FTS matches and their bm25 score for a search', () => {
    const { sql, params } = buildPageQuery(
      plan({ sort: 'relevance', filters: { ...NO_FILTERS, match: '"alien"*', yearFrom: 1979 } }),
    );

    expect(sql).toMatch(
      /^WITH matches AS MATERIALIZED \(SELECT rowid AS movie_id, bm25\(movies_fts, /,
    );
    expect(sql).toContain('FROM movies m JOIN matches ON matches.movie_id = m.id WHERE');
    expect(sql).toContain('ORDER BY matches.score ASC, m.id ASC');
    expect(params).toEqual(['"alien"*', 1979, 25]);
  });

  it('anchors a relevance cursor on the current score of its row', () => {
    const { sql, params } = buildPageQuery(
      plan({
        sort: 'relevance',
        filters: { ...NO_FILTERS, match: '"alien"*' },
        after: { sort: 'relevance', value: -2.5, id: 9 },
      }),
    );

    expect(sql).toContain(
      'AND (matches.score, m.id) > (COALESCE((SELECT score FROM matches WHERE movie_id = ?), ?), ?)',
    );
    expect(params).toEqual(['"alien"*', 9, -2.5, 9, 25]);
  });

  it('keeps user text out of the SQL string', () => {
    const { sql } = buildPageQuery(
      plan({ filters: { ...NO_FILTERS, match: '"x\'); DROP"*', language: "x'--" } }),
    );

    expect(sql).not.toContain('DROP');
    expect(sql).not.toContain("x'--");
  });
});

describe('buildCountQuery', () => {
  it('has the same source and conditions, without keyset, order or limit', () => {
    const filters: MovieListFilters = { ...NO_FILTERS, match: '"alien"*', genres: ['horror'] };

    const { sql, params } = buildCountQuery(filters);

    expect(sql).toContain('SELECT COUNT(*) AS total FROM movies m JOIN matches');
    expect(sql).not.toMatch(/ORDER BY|LIMIT/);
    expect(params).toEqual(['"alien"*', 'horror', 1]);
  });
});
