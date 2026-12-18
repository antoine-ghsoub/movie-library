import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { LiveRegion, useAnnouncer } from '@/components/feedback/LiveRegion';
import { APP_NAME } from '@/lib/page-title';

/** The page's own name: the tab title without the site suffix, else the h1, else the site. */
function currentPageName(): string {
  const suffix = ` · ${APP_NAME}`;
  if (document.title.endsWith(suffix)) return document.title.slice(0, -suffix.length);
  return document.querySelector('#main h1')?.textContent?.trim() || APP_NAME;
}

/**
 * After a client-side navigation to another page (the path changed; search or hash changes,
 * such as catalog filters, do not count):
 * 1. moves keyboard focus to the new page's heading (PageHeading), or to <main> if there is
 *    none, without scrolling, so ScrollRestoration keeps its position on Back;
 * 2. announces the page name in a polite live region.
 * Nothing happens on the first load: the browser already reads the page title then.
 *
 * Rendered after the page in RootLayout, so its effect runs after the page's own effects
 * (including usePageTitle) in the same commit.
 */
export function RouteAnnouncer() {
  const { pathname } = useLocation();
  const { message, announce } = useAnnouncer();
  const previousPathname = useRef(pathname);

  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;

    const target =
      document.querySelector<HTMLElement>('#main [data-page-heading]') ??
      document.getElementById('main');
    target?.focus({ preventScroll: true });
    announce(currentPageName());
  }, [pathname, announce]);

  return <LiveRegion message={message} />;
}
