import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
// RouterProvider from 'react-router', not 'react-router/dom' as in main.tsx: under Vitest the
// two entry points load different builds (CommonJS and ESM) with separate router contexts.
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { routes as appRoutes } from '@/app/router';
import { Toaster } from '@/components/ui/sonner';
import { sessionQueryKey, type SessionUser } from '@/features/auth/session';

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
  routes: RouteObject[],
  { route = '/', user = null, queryClient = createTestQueryClient() }: RenderOptions,
) {
  // The session comes from this cache entry, so tests never wait for a request.
  queryClient.setQueryData(sessionQueryKey, user);
  const router = createMemoryRouter(routes, { initialEntries: [route] });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );

  return { ...result, router, queryClient, userEvent: userEvent.setup() };
}

/**
 * Renders one component the way the app would: inside a memory router, a fresh React Query
 * client, the toast outlet and the given session.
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
  return renderRouter(routes, options);
}

/** Renders the whole app (shell, guards, lazy pages) at `route`. */
export function renderApp(options: Omit<RenderOptions, 'path'> = {}) {
  return renderRouter(appRoutes, options);
}
