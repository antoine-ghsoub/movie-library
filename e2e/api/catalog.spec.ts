import { Api, expectStatus } from '../support/api';
import { expect, test } from '../support/fixtures';

interface MovieSummary {
  id: number;
  title: string;
  year: number;
  runtimeMinutes: number | null;
  genres: { slug: string }[];
}
interface Page<T> {
  items: T[];
  nextCursor: string | null;
  total: number;
}
type Params = Record<string, string | number | string[]>;

/** Follows `nextCursor` to the end (at most `maxPages` pages) and returns every page. */
async function walk(api: Api, params: Params, maxPages = 50): Promise<Page<MovieSummary>[]> {
  const pages: Page<MovieSummary>[] = [];
  let cursor: string | null = null;
  do {
    const query: Params = cursor ? { ...params, cursor } : params;
    const page = await expectStatus<Page<MovieSummary>>(await api.get('/movies', query), 200);
    pages.push(page);
    cursor = page.nextCursor;
  } while (cursor && pages.length < maxPages);
  return pages;
}

function ids(pages: Page<MovieSummary>[]): number[] {
  return pages.flatMap((page) => page.items.map((movie) => movie.id));
}

test.describe('catalog API', () => {
  test('the seeded catalog is there', async ({ api }) => {
    const first = await expectStatus<Page<MovieSummary>>(await api.get('/movies'), 200);
    expect(first.total).toBeGreaterThanOrEqual(200);
    expect(first.items).toHaveLength(24);
    expect(first.nextCursor).not.toBeNull();
  });

  test('filters: every result matches and the count equals `total`', async ({ api }) => {
    const params: Params = { genre: ['drama'], yearFrom: 1990, yearTo: 1999, limit: 60 };
    const pages = await walk(api, params);
    const movies = pages.flatMap((page) => page.items);

    expect(movies.length).toBeGreaterThan(0);
    expect(movies.length).toBe(pages[0]!.total);
    for (const movie of movies) {
      expect(movie.year, movie.title).toBeGreaterThanOrEqual(1990);
      expect(movie.year, movie.title).toBeLessThanOrEqual(1999);
      expect(
        movie.genres.map((genre) => genre.slug),
        movie.title,
      ).toContain('drama');
    }
    expect(new Set(ids(pages)).size).toBe(movies.length);
  });

  test('several genres mean all of them, and narrowing never adds results', async ({ api }) => {
    const drama = (await walk(api, { genre: ['drama'], limit: 60 }))[0]!.total;
    const both = await walk(api, { genre: ['drama', 'crime'], limit: 60 });
    const movies = both.flatMap((page) => page.items);
    expect(both[0]!.total).toBeLessThanOrEqual(drama);
    expect(movies.length).toBe(both[0]!.total);
    for (const movie of movies) {
      const slugs = movie.genres.map((genre) => genre.slug);
      expect(slugs, movie.title).toEqual(expect.arrayContaining(['drama', 'crime']));
    }
  });

  test('search finds a title and is consistent with `total`', async ({ api }) => {
    // Take a real title from the catalog and search for its most distinctive word.
    const sample = await expectStatus<Page<MovieSummary>>(
      await api.get('/movies', { sort: 'title', limit: 60 }),
      200,
    );
    const target = sample.items.find((movie) => /[a-z]{6,}/i.test(movie.title))!;
    const word = target.title.match(/[a-z]{6,}/i)![0];

    const pages = await walk(api, { q: word, limit: 60 });
    expect(ids(pages)).toContain(target.id);
    expect(ids(pages).length).toBe(pages[0]!.total);

    // Hostile input is a plain search, never an error.
    const hostile = await api.get('/movies', { q: '"unbalanced AND (OR* NEAR' });
    expect(hostile.status()).toBe(200);
  });

  test('a search that matches nothing is an empty page', async ({ api }) => {
    const page = await expectStatus<Page<MovieSummary>>(
      await api.get('/movies', { q: 'zzqxjvw' }),
      200,
    );
    expect(page).toEqual({ items: [], nextCursor: null, total: 0 });
  });

  test('unknown or invalid parameters are refused', async ({ api }) => {
    expect((await api.get('/movies', { colour: 'red' })).status()).toBe(400);
    expect((await api.get('/movies', { genre: ['not-a-genre'] })).status()).toBe(400);
    expect((await api.get('/movies', { limit: 1000 })).status()).toBe(400);
    expect((await api.get('/movies', { cursor: 'garbage' })).status()).toBe(400);
  });

  for (const sort of ['title', '-year', 'popular', '-rating']) {
    test(`keyset pagination walks 3 pages with no duplicates (sort ${sort})`, async ({ api }) => {
      const pages = await walk(api, { sort, limit: 10 }, 3);
      expect(pages).toHaveLength(3);
      for (const page of pages) expect(page.items).toHaveLength(10);
      expect(new Set(ids(pages)).size).toBe(30);

      // The same 30 films as one page of 30, in the same order.
      const single = await expectStatus<Page<MovieSummary>>(
        await api.get('/movies', { sort, limit: 30 }),
        200,
      );
      expect(ids(pages)).toEqual(single.items.map((movie) => movie.id));
    });
  }

  test('a cursor only works with the sort it came from', async ({ api }) => {
    const first = await expectStatus<Page<MovieSummary>>(
      await api.get('/movies', { sort: 'title', limit: 5 }),
      200,
    );
    const response = await api.get('/movies', { sort: '-year', cursor: first.nextCursor! });
    expect(response.status()).toBe(400);
  });
});
