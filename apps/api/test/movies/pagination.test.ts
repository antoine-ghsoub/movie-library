// Keyset pagination of GET /movies: walking every page of every sort returns each movie exactly
// once, in order, even when the data has ties on the sort column and rows are added mid-walk.
import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../src/common/pagination/cursor.js';
import { movies } from '../../src/db/schema.js';
import type { MovieSort } from '../../src/modules/movies/dto/movie-filters.dto.js';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createUser } from '../helpers/factories.js';

interface Page {
  items: Array<{ id: number }>;
  nextCursor: string | null;
  total: number;
}

type Query = Record<string, string | number>;

const T0 = Date.UTC(2026, 0, 1);

/**
 * Ties on every sort column: two "Alien"s that differ only in case (title, year, popularity and
 * creation time all equal), equal ratings, unrated movies (rating 0), equal years. Runtime and
 * language are NULL on some rows; the sort columns themselves are NOT NULL in the schema, so a
 * cursor never has to compare a NULL.
 */
const CATALOG = [
  { title: 'Alien', year: 1979, popularity: 90, createdAt: T0, scores: [8, 9] },
  { title: 'alien', year: 1979, popularity: 90, createdAt: T0, scores: [9, 8] },
  { title: 'Aliens', year: 1986, popularity: 80, createdAt: T0 + 1, scores: [7] },
  { title: 'Blade Runner', year: 1982, popularity: 80, createdAt: T0 + 1, scores: [] },
  { title: 'Brazil', year: 1985, popularity: 40, createdAt: T0 + 2, scores: [] },
  { title: 'Children of Men', year: 2006, popularity: 70, createdAt: T0 + 2, scores: [7] },
  { title: 'Dune', year: 2021, popularity: 70, createdAt: T0 + 3, scores: [6, 8] },
  { title: 'Dune', year: 1984, popularity: 30, createdAt: T0 + 3, scores: [4] },
  { title: 'Ex Machina', year: 2014, popularity: 60, createdAt: T0 + 4, scores: [10] },
  { title: 'Gattaca', year: 1997, popularity: 30, createdAt: T0 + 5, scores: [] },
  { title: 'Her', year: 2013, popularity: 50, createdAt: T0 + 5, scores: [8] },
  { title: 'Moon', year: 2009, popularity: 20, createdAt: T0 + 6, scores: [7, 7] },
  { title: 'Solaris', year: 1972, popularity: 20, createdAt: T0 + 6, scores: [] },
  { title: 'Stalker', year: 1979, popularity: 60, createdAt: T0 + 7, scores: [9] },
];

interface Row {
  id: number;
  title: string;
  year: number;
  popularity: number;
  ratingAvg: number;
  createdAt: number;
}

/** The expected order of every column sort, computed independently of the SQL. */
const ORACLES: Record<Exclude<MovieSort, 'relevance'>, (a: Row, b: Row) => number> = {
  popular: (a, b) => b.popularity - a.popularity || b.id - a.id,
  // SQLite NOCASE folds ASCII letters only; these titles are ASCII.
  title: (a, b) =>
    a.title.toLowerCase() < b.title.toLowerCase()
      ? -1
      : a.title.toLowerCase() > b.title.toLowerCase()
        ? 1
        : a.id - b.id,
  year: (a, b) => a.year - b.year || a.id - b.id,
  '-year': (a, b) => b.year - a.year || b.id - a.id,
  '-rating': (a, b) => b.ratingAvg - a.ratingAvg || b.id - a.id,
  '-created': (a, b) => b.createdAt - a.createdAt || b.id - a.id,
};
const COLUMN_SORTS = Object.keys(ORACLES) as Array<keyof typeof ORACLES>;

describe('GET /movies pagination', () => {
  let t: TestApp;

  /** Follows nextCursor to the end. `between(n)` runs after page n has been read. */
  async function walk(query: Query, between?: (pageNumber: number) => void): Promise<Page[]> {
    const pages: Page[] = [];
    let cursor: string | null = null;
    do {
      const page: Page = (
        await anonymous(t)
          .get('/api/v1/movies')
          .query(cursor ? { ...query, cursor } : query)
          .expect(200)
      ).body;
      pages.push(page);
      cursor = page.nextCursor;
      between?.(pages.length);
    } while (cursor !== null);
    return pages;
  }

  const idsOf = (pages: Page[]) => pages.flatMap((page) => page.items.map((item) => item.id));

  function allRows(): Row[] {
    return t.db
      .select()
      .from(movies)
      .orderBy(asc(movies.id))
      .all()
      .map((movie) => ({ ...movie, createdAt: movie.createdAt.getTime() }));
  }

  beforeAll(async () => {
    t = await createTestApp();
    const raters = [createUser(t.db), createUser(t.db)];
    for (const { scores, createdAt, ...columns } of CATALOG) {
      const movie = createMovie(t.db, {
        ...columns,
        createdAt: new Date(createdAt),
        overview: `${columns.title} is a science fiction film.`,
        runtimeMinutes: columns.popularity > 50 ? 100 + columns.popularity : null,
        language: columns.popularity > 50 ? 'English' : null,
      });
      scores.forEach((score, index) =>
        createRating(t.db, { movieId: movie.id, userId: raters[index]!.id, score }),
      );
    }
  });

  afterAll(async () => {
    await t.close();
  });

  describe.each(COLUMN_SORTS)('sort=%s', (sort) => {
    it.each([1, 3, 5])('walks every movie once, in order, %i per page', async (limit) => {
      const expected = allRows().sort(ORACLES[sort]);

      const pages = await walk({ sort, limit });

      expect(idsOf(pages)).toEqual(expected.map((row) => row.id));
      expect(pages).toHaveLength(Math.ceil(expected.length / limit));
      for (const page of pages) {
        expect(page.total).toBe(expected.length);
      }
      expect(pages.at(-1)?.nextCursor).toBeNull();
    });
  });

  describe('sort=relevance', () => {
    it('walks the same sequence as one big page, ties included', async () => {
      // Every overview contains "science"; the two Aliens have identical text, so equal scores.
      const [onePage] = await walk({ q: 'science', limit: 60 });

      const pages = await walk({ q: 'science', sort: 'relevance', limit: 2 });

      expect(onePage?.items).toHaveLength(CATALOG.length);
      expect(idsOf(pages)).toEqual(onePage?.items.map((item) => item.id));
      for (const page of pages) {
        expect(page.total).toBe(CATALOG.length);
      }
    });

    it('ranks within the walk: title hits before the rest', async () => {
      const pages = await walk({ q: 'alien', limit: 1 });

      // "Alien", "alien" (tied, by id) and "Aliens": title hits only, so the first three.
      const titles = idsOf(pages).map((id) => allRows().find((row) => row.id === id)?.title);
      expect(titles).toEqual(['Alien', 'alien', 'Aliens']);
    });
  });

  it('walks a filtered list with the same guarantees', async () => {
    const expected = allRows()
      .filter((row) => row.popularity > 50)
      .sort(ORACLES['-rating']);

    const pages = await walk({ sort: '-rating', runtimeMin: 1, limit: 2 });

    expect(idsOf(pages)).toEqual(expected.map((row) => row.id));
    expect(pages.every((page) => page.total === expected.length)).toBe(true);
  });

  describe('cursor validation', () => {
    async function expectCursorError(query: Query) {
      const response = await anonymous(t).get('/api/v1/movies').query(query).expect(400);
      expect(response.body).toMatchObject({ status: 400 });
      expect(response.body.errors).toEqual([{ path: 'cursor', message: expect.any(String) }]);
      return response.body.errors[0].message as string;
    }

    it('rejects a malformed cursor', async () => {
      await expectCursorError({ cursor: 'not a cursor!' });
      await expectCursorError({ cursor: Buffer.from('{"s":').toString('base64url') });
    });

    it('rejects a cursor issued for another sort', async () => {
      const page = await anonymous(t).get('/api/v1/movies').query({ sort: 'year', limit: 2 });

      const message = await expectCursorError({ sort: 'title', cursor: page.body.nextCursor });

      expect(message).toBe('cursor was issued for sort "year", not "title"');
    });

    it('rejects a cursor whose value has the wrong type for the sort', async () => {
      await expectCursorError({
        sort: 'year',
        cursor: encodeCursor({ sort: 'year', value: 'x', id: 1 }),
      });
      await expectCursorError({
        sort: 'title',
        cursor: encodeCursor({ sort: 'title', value: 1, id: 1 }),
      });
      await expectCursorError({ cursor: encodeCursor({ sort: 'popular', value: null, id: 1 }) });
    });

    it('bounds the page size to 1..60', async () => {
      for (const limit of [0, 61, -1]) {
        const response = await anonymous(t).get('/api/v1/movies').query({ limit }).expect(400);
        expect(response.body.errors.map((error: { path: string }) => error.path)).toEqual([
          'limit',
        ]);
      }
      const response = await anonymous(t).get('/api/v1/movies').query({ limit: 60 }).expect(200);
      expect(response.body.items).toHaveLength(CATALOG.length);
      expect(response.body.nextCursor).toBeNull();
    });
  });

  // These add movies, so they run last and compute their expectations from the current rows.
  describe('rows added mid-walk', () => {
    it.each(COLUMN_SORTS)(
      'sort=%s neither repeats nor skips the rows that were already there',
      async (sort) => {
        const before = allRows().sort(ORACLES[sort]);
        let added = 0;

        const pages = await walk({ sort, limit: 4 }, (pageNumber) => {
          if (pageNumber === 1) {
            // Sorts into the middle for most orders, and right at the front for -created.
            added = createMovie(t.db, { title: 'Brave New Film', year: 1990, popularity: 55 }).id;
          }
        });

        const seen = idsOf(pages);
        expect(seen.filter((id) => id !== added)).toEqual(before.map((row) => row.id));
        expect(seen.filter((id) => id === added).length).toBeLessThanOrEqual(1);
      },
    );

    it('sort=relevance keeps its place although new movies shift every bm25 score', async () => {
      const query = { q: 'science fiction', limit: 3 };
      const [onePage] = await walk({ ...query, limit: 60 });
      const before = onePage?.items.map((item) => item.id) ?? [];
      const added: number[] = [];

      const pages = await walk(query, (pageNumber) => {
        if (pageNumber === 1) {
          // Matching and non-matching rows change the index statistics bm25 is computed from.
          added.push(
            createMovie(t.db, { title: 'Science Fiction Science', overview: 'Science fiction.' })
              .id,
            createMovie(t.db, { overview: 'A very long overview. '.repeat(30) }).id,
          );
        }
      });

      expect(before).toHaveLength(CATALOG.length);
      expect(idsOf(pages).filter((id) => !added.includes(id))).toEqual(before);
    });
  });
});
