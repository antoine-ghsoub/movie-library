import type { InfiniteData } from '@tanstack/react-query';
import type { Page } from '@/api/types';

/**
 * Helpers that change one item of a cached paged list (useInfiniteQuery data: `pages` of
 * `{ items, nextCursor, total }`) without refetching it. Each returns the data unchanged when
 * there is none or it is not a paged list, so they are safe with setQueriesData.
 */
export type PagedData<T> = InfiniteData<Page<T>, unknown>;

export function mapPagedItems<T>(
  data: PagedData<T> | undefined,
  map: (item: T) => T,
): PagedData<T> | undefined {
  if (!data?.pages) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({ ...page, items: page.items.map(map) })),
  };
}

export function removePagedItem<T extends { id: number }>(
  data: PagedData<T> | undefined,
  id: number,
): PagedData<T> | undefined {
  if (!data?.pages) return data;
  const found = data.pages.some((page) => page.items.some((item) => item.id === id));
  if (!found) return data;
  return {
    ...data,
    // Every page carries the overall total, so each one goes down.
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((item) => item.id !== id),
      total: page.total - 1,
    })),
  };
}

/** Adds an item at the top of the first page, for lists sorted newest first. */
export function prependPagedItem<T>(
  data: PagedData<T> | undefined,
  item: T,
): PagedData<T> | undefined {
  if (!data?.pages) return data;
  return {
    ...data,
    pages: data.pages.map((page, index) => ({
      ...page,
      items: index === 0 ? [item, ...page.items] : page.items,
      total: page.total + 1,
    })),
  };
}

/** Every loaded item, in order. */
export function pagedItems<T>(data: PagedData<T> | undefined): T[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** The list's total, from the most recent page. */
export function pagedTotal<T>(data: PagedData<T> | undefined): number {
  return data?.pages.at(-1)?.total ?? 0;
}
