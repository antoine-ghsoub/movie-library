import { useMemo } from 'react';
import { Outlet, ScrollRestoration } from 'react-router';
import { useMeta } from '@/api/queries';
import { RouteAnnouncer } from '@/app/RouteAnnouncer';
import { PosterModeContext } from '@/components/media/poster-mode';
import { AppShell } from '@/components/layout/AppShell';
import { useSignOutCompletion } from '@/features/auth/session';

/** Root route element: the shell around every page, plus scroll and focus management. */
export function RootLayout() {
  useSignOutCompletion();
  // With POSTERS=generated the server sends no poster URLs; draw every poster instead.
  const { posters } = useMeta();
  const posterMode = useMemo(() => ({ forceGenerated: posters === 'generated' }), [posters]);

  return (
    <PosterModeContext value={posterMode}>
      <AppShell>
        <Outlet />
      </AppShell>
      {/* Restores the scroll position on Back/Forward and scrolls to the top on new pages. */}
      <ScrollRestoration />
      <RouteAnnouncer />
    </PosterModeContext>
  );
}
