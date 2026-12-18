import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
// RouterProvider from 'react-router', not 'react-router/dom' as in main.tsx: under Vitest the
// two entry points load different builds (CommonJS and ESM) with separate router contexts.
// flushSync is passed in by hand, as 'react-router/dom' does.
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { queryKeys } from '@/api/queries';
import type { Meta } from '@/api/types';
import { AppProviders } from '@/app/providers';
import { createRoutes } from '@/app/router';
import { Toaster } from '@/components/ui/sonner';
import type { SessionUser } from '@/features/auth/session';
import { testMeta } from './fixtures';

export interface RenderOptions {
  /** Starting URL, e.g. '/movies/42?tab=reviews'. Defaults to '/'. */
  route?: string;
  /**
   * Route pattern the UI is mounted at, so `useParams` works: '/movies/:id'. Defaults to
   * matching any URL.
   */
  path?: string;
  /** The signed-in user, or null (the default) for an anonymous visitor. */
  user?: SessionUser | null;
  /** Changes to the app settings (GET /meta) for this test, e.g. `{ aiEnabled: false }`. */
  meta?: Partial<Meta>;
  /** Bring your own client to inspect or pre-fill the cache; a fresh one by default. */
  queryClient?: QueryClient;
}

/** A client for one test: no retries (failures show at once) and no cache sharing. */
export function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
}

function renderRouter(
  routes: (queryClient: QueryClient) => RouteObject[],
  { route = '/', user = null, meta, queryClient = createTestQueryClient() }: RenderOptions,
) {
  // Session and settings come from these cache entries, so tests never wait for a request.
  queryClient.setQueryData(queryKeys.me, user);
  queryClient.setQueryData(queryKeys.meta, { ...testMeta, ...meta });
  const router = createMemoryRouter(routes(queryClient), { initialEntries: [route] });

  const result = render(
    <AppProviders queryClient={queryClient} toaster={<Toaster />}>
      <RouterProvider router={router} flushSync={(update) => void flushSync(update)} />
    </AppProviders>,
  );

  return { ...result, router, queryClient, userEvent: userEvent.setup() };
}

/**
 * Renders one component the way the app would: inside a memory router, a fresh React Query
 * client, the toast outlet, the given session and the test app settings.
 *
 *   const { userEvent, router } = renderWithProviders(<MoviePage />, {
 *     route: '/movies/42', path: '/movies/:id', user: testUsers.member,
 *   });
 *   await userEvent.click(screen.getByRole('button', { name: 'Watchlist' }));
 *   expect(router.state.location.pathname).toBe('/movies/42');
 */
export function renderWithProviders(ui: ReactElement, options: RenderOptions = {}) {
  const { path = '*' } = options;
  const routes: RouteObject[] = [{ path, element: ui }];
  // Navigating away from a specific path lands on a marker the test can look for.
  if (path !== '*') routes.push({ path: '*', element: <p>Left the route under test</p> });
  return renderRouter(() => routes, options);
}

/** Renders the whole app (root loader, shell, guards, lazy pages) at `route`. */
export function renderApp(options: Omit<RenderOptions, 'path'> = {}) {
  return renderRouter(createRoutes, options);
}
