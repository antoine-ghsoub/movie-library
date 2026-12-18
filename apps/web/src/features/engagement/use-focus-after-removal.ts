import { useCallback, useEffect, useRef, type RefObject } from 'react';

/**
 * Keeps keyboard focus in a list whose items the user can remove (a review, a saved film). The
 * removed item usually held focus, which would otherwise fall back to the top of the page.
 *
 *   const { listRef, noteRemoval } = useFocusAfterRemoval(ids, headingRef);
 *   <ul ref={listRef}>…</ul>
 *   // when the user removes the item at `index`:
 *   noteRemoval(id, index);
 *
 * Once `ids` no longer contains the removed id, focus moves to the first control of the item
 * now at that position, else of the item before it, else to `fallback` (the list's heading).
 */
export function useFocusAfterRemoval(
  ids: readonly number[],
  fallback: RefObject<HTMLElement | null>,
) {
  const listRef = useRef<HTMLUListElement>(null);
  const removal = useRef<{ id: number; index: number } | null>(null);

  useEffect(() => {
    const pending = removal.current;
    if (pending === null || ids.includes(pending.id)) return;
    removal.current = null;
    // A confirmation dialog that unmounts with the item hands focus back to its (now removed)
    // trigger in a timeout of its own (Radix); this timeout is queued after it, so it wins.
    window.setTimeout(() => {
      const items = listRef.current?.children ?? [];
      const item = items[pending.index] ?? items[pending.index - 1];
      const control = item?.querySelector<HTMLElement>('a[href], button:not([disabled])');
      (control ?? fallback.current)?.focus();
    }, 0);
  }, [ids, fallback]);

  const noteRemoval = useCallback((id: number, index: number) => {
    removal.current = { id, index };
  }, []);

  return { listRef, noteRemoval };
}
