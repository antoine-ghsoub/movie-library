import { useCallback, useSyncExternalStore } from 'react';

/** True while the CSS media query matches; re-renders when that changes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Tailwind's `md` breakpoint (48rem): the header shows the full navigation from here up. */
export const DESKTOP_QUERY = '(min-width: 48rem)';
