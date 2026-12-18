import { useEffect } from 'react';

export const APP_NAME = 'Movie Library';

export function formatPageTitle(pageTitle?: string): string {
  return pageTitle ? `${pageTitle} · ${APP_NAME}` : APP_NAME;
}

/**
 * Sets the browser tab title for the current page: "Watchlist · Movie Library". Every page
 * calls it once; the route announcer reads the same text to screen readers after navigation.
 * Pass a short fallback while data loads, e.g. `usePageTitle(movie?.title ?? 'Film')`.
 */
export function usePageTitle(pageTitle: string | undefined) {
  useEffect(() => {
    document.title = formatPageTitle(pageTitle);
  }, [pageTitle]);
}
