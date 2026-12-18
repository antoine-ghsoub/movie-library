import { describe, expect, it } from 'vitest';
import { decodeCursor } from './cursor.js';
import { buildPage, DEFAULT_PAGE_LIMIT, PageQueryDto } from './page.js';

interface Row {
  id: number;
  year: number;
}

const rows = (count: number): Row[] =>
  Array.from({ length: count }, (_, index) => ({ id: index + 1, year: 2000 + index }));

const keyOf = (row: Row) => ({ value: row.year, id: row.id });

describe('buildPage', () => {
  it('returns `limit` items and a cursor at the last one when an extra row was fetched', () => {
    const page = buildPage(rows(4), { limit: 3, total: 10, sort: 'year', keyOf });

    expect(page.items.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(page.total).toBe(10);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor ?? '', 'year')).toEqual({
      sort: 'year',
      value: 2002,
      id: 3,
    });
  });

  it('returns no cursor on the last page', () => {
    expect(buildPage(rows(3), { limit: 3, total: 3, sort: 'year', keyOf }).nextCursor).toBeNull();
    expect(buildPage(rows(1), { limit: 3, total: 1, sort: 'year', keyOf }).nextCursor).toBeNull();
  });

  it('handles an empty result', () => {
    expect(buildPage([], { limit: 24, total: 0, sort: 'year', keyOf })).toEqual({
      items: [],
      nextCursor: null,
      total: 0,
    });
  });
});

describe('PageQueryDto', () => {
  it('defaults the limit to 24', () => {
    expect(new PageQueryDto().limit).toBe(DEFAULT_PAGE_LIMIT);
    expect(DEFAULT_PAGE_LIMIT).toBe(24);
  });
});
