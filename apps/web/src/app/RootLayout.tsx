import { Outlet, ScrollRestoration } from 'react-router';
import { RouteAnnouncer } from '@/app/RouteAnnouncer';
import { AppShell } from '@/components/layout/AppShell';

/** Root route element: the shell around every page, plus scroll and focus management. */
export function RootLayout() {
  return (
    <>
      <AppShell>
        <Outlet />
      </AppShell>
      {/* Restores the scroll position on Back/Forward and scrolls to the top on new pages. */}
      <ScrollRestoration />
      <RouteAnnouncer />
    </>
  );
}
