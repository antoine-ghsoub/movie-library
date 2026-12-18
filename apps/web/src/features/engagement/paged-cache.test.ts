import { describe, expect, it } from 'vitest';
import { makePage } from '@/test/fixtures';
import {
  mapPagedItems,
  pagedItems,
  pagedTotal,
  prependPagedItem,
  removePagedItem,
  type PagedData,
} from './paged-cache';

type Item = { id: number; name: string };

const data: PagedData<Item> = {
  pages: [
    makePage(
      [
        { id: 3, name: 'c' },
        { id: 2, name: 'b' },
      ],
      { nextCursor: 'c2', total: 3 },
    ),
    makePage([{ id: 1, name: 'a' }], { total: 3 }),
  ],
  pageParams: [undefined, 'c2'],
};

describe('paged cache helpers', () => {
  it('reads the items of every page and the total', () => {
    expect(pagedItems(data).map((item) => item.id)).toEqual([3, 2, 1]);
    expect(pagedTotal(data)).toBe(3);
    expect(pagedItems(undefined)).toEqual([]);
    expect(pagedTotal(undefined)).toBe(0);
  });

  it('removes an item from whichever page holds it and lowers the total on every page', () => {
    const next = removePagedItem(data, 1);
    expect(pagedItems(next).map((item) => item.id)).toEqual([3, 2]);
    expect(next?.pages.map((page) => page.total)).toEqual([2, 2]);
  });

  it('leaves the data alone when the item is not loaded', () => {
    expect(removePagedItem(data, 99)).toBe(data);
  });

  it('adds an item at the top', () => {
    const next = prependPagedItem(data, { id: 4, name: 'd' });
    expect(pagedItems(next).map((item) => item.id)).toEqual([4, 3, 2, 1]);
    expect(pagedTotal(next)).toBe(4);
  });

  it('replaces items in place', () => {
    const next = mapPagedItems(data, (item) => (item.id === 2 ? { ...item, name: 'B' } : item));
    expect(pagedItems(next).map((item) => item.name)).toEqual(['c', 'B', 'a']);
    expect(next?.pageParams).toBe(data.pageParams);
  });

  it('does nothing before the first page has loaded', () => {
    expect(removePagedItem(undefined, 1)).toBeUndefined();
    expect(prependPagedItem(undefined, { id: 4, name: 'd' })).toBeUndefined();
  });
});
