// EXPLAIN QUERY PLAN of the catalog page query: every column sort is served by its (column, id)
// index, in order, so SQLite stops after limit + 1 rows instead of sorting the whole table.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../src/common/pagination/cursor.js';
import { DatabaseService } from '../../src/db/database.service.js';
import {
  MovieListQueryDto,
  type MovieSort,
} from '../../src/modules/movies/dto/movie-filters.dto.js';
import { buildCountQuery, buildPageQuery } from '../../src/modules/movies/movie-list-sql.js';
import { planMovieList } from '../../src/modules/movies/movie-list-plan.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie } from '../helpers/factories.js';

const INDEX_OF_SORT: Record<Exclude<MovieSort, 'relevance'>, string> = {
  popular: 'movies_popularity_idx',
  title: 'movies_title_idx',
  year: 'movies_year_idx',
  '-year': 'movies_year_idx',
  '-rating': 'movies_rating_idx',
  '-created': 'movies_created_idx',
};
const COLUMN_SORTS = Object.keys(INDEX_OF_SORT) as Array<keyof typeof INDEX_OF_SORT>;

describe('query plans of GET /movies', () => {
  let t: TestApp;

  /** The `detail` column of EXPLAIN QUERY PLAN, one line per step. */
  function planOf(query: Partial<MovieListQueryDto>): string[] {
    const { sql, params } = buildPageQuery(
      planMovieList(Object.assign(new MovieListQueryDto(), query)),
    );
    const rows = t.app
      .get(DatabaseService)
      .sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...params) as Array<{ detail: string }>;
    return rows.map((row) => row.detail);
  }

  beforeAll(async () => {
    t = await createTestApp();
    for (let index = 0; index < 50; index++) {
      createMovie(t.db, { year: 1950 + index, popularity: index % 7 });
    }
  });

  afterAll(async () => {
    await t.close();
  });

  describe.each(COLUMN_SORTS)('sort=%s', (sort) => {
    const cursorValue = sort === 'title' ? 'Test Movie 20' : 20;

    it('reads its index in order, without a sort step', () => {
      const plan = planOf({ sort });

      expect(plan).toEqual([
        expect.stringMatching(`^SCAN m USING (COVERING )?INDEX ${INDEX_OF_SORT[sort]}`),
      ]);
    });

    it('seeks the index to the cursor for the next page', () => {
      const cursor = encodeCursor({ sort, value: cursorValue, id: 20 });

      const plan = planOf({ sort, cursor });

      expect(plan).toEqual([
        expect.stringMatching(`^SEARCH m USING (COVERING )?INDEX ${INDEX_OF_SORT[sort]} \\(`),
      ]);
    });
  });

  it('keeps the index order when a cheap filter is added', () => {
    const plan = planOf({ sort: 'popular', language: 'English', minRating: 5 });

    expect(plan.join('\n')).toContain('movies_popularity_idx');
    expect(plan.join('\n')).not.toContain('TEMP B-TREE FOR ORDER BY');
  });

  it('drives a search from the FTS index and sorts only the matches', () => {
    // bm25 is computed per query, so relevance needs a sort step; it only sorts the matching rows.
    const plan = planOf({ q: 'test movie' });

    expect(plan).toEqual([
      'MATERIALIZE matches',
      expect.stringMatching(/^SCAN movies_fts VIRTUAL TABLE INDEX/),
      'SCAN matches',
      'SEARCH m USING INTEGER PRIMARY KEY (rowid=?)',
      'USE TEMP B-TREE FOR ORDER BY',
    ]);
  });

  it('counts with the same filters and no sort', () => {
    const { sql, params } = buildCountQuery(
      planMovieList(Object.assign(new MovieListQueryDto(), { yearFrom: 1990 })).filters,
    );
    const plan = t.app
      .get(DatabaseService)
      .sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...params) as Array<{ detail: string }>;

    expect(plan.map((row) => row.detail)).toEqual([
      expect.stringMatching(/^SEARCH m USING (COVERING )?INDEX movies_year_idx \(year>\?\)/),
    ]);
  });
});
