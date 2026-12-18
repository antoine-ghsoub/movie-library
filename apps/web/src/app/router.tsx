import { Film } from 'lucide-react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { RootLayout } from '@/app/RootLayout';
import { RootErrorBoundary, RouteErrorBoundary } from '@/app/RouteError';
import { RequireGuest, RequireRole } from '@/features/auth/RequireRole';
import { NotFoundPage } from '@/pages/NotFoundPage';

/** Shown once, while the first page's code downloads. */
function AppLoading() {
  return (
    <div role="status" className="grid min-h-dvh place-items-center">
      <Film className="size-8 text-primary motion-safe:animate-pulse" aria-hidden />
      <span className="sr-only">Loading Movie Library…</span>
    </div>
  );
}

/**
 * Every page, each loaded on demand from its feature folder so the first download stays small.
 * Page modules export a named component (`HomePage`, ...); a feature replaces the file's
 * contents but keeps that name. Access rules sit here, as RequireRole layout routes; the API
 * applies the same rules.
 */
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RootErrorBoundary />,
    HydrateFallback: AppLoading,
    children: [
      {
        // Errors in a page replace only the page; the header stays usable.
        errorElement: <RouteErrorBoundary />,
        children: [
          {
            index: true,
            lazy: async () => ({
              Component: (await import('@/features/catalog/pages/HomePage')).HomePage,
            }),
          },
          {
            path: 'movies/:id',
            lazy: async () => ({
              Component: (await import('@/features/movie-detail/pages/MovieDetailPage'))
                .MovieDetailPage,
            }),
          },
          {
            path: 'about',
            lazy: async () => ({
              Component: (await import('@/pages/AboutPage')).AboutPage,
            }),
          },
          {
            element: <RequireRole minRole="member" />,
            children: [
              {
                path: 'watchlist',
                lazy: async () => ({
                  Component: (await import('@/features/engagement/pages/WatchlistPage'))
                    .WatchlistPage,
                }),
              },
            ],
          },
          {
            element: <RequireRole minRole="editor" />,
            children: [
              {
                path: 'movies/new',
                lazy: async () => ({
                  Component: (await import('@/features/movie-editor/pages/MovieCreatePage'))
                    .MovieCreatePage,
                }),
              },
              {
                path: 'movies/:id/edit',
                lazy: async () => ({
                  Component: (await import('@/features/movie-editor/pages/MovieEditPage'))
                    .MovieEditPage,
                }),
              },
              {
                path: 'moderation',
                lazy: async () => ({
                  Component: (await import('@/features/moderation/pages/ModerationPage'))
                    .ModerationPage,
                }),
              },
            ],
          },
          {
            path: 'admin',
            element: <RequireRole minRole="admin" />,
            children: [
              {
                lazy: async () => ({
                  Component: (await import('@/features/admin/pages/AdminLayout')).AdminLayout,
                }),
                children: [
                  { index: true, element: <Navigate to="users" replace /> },
                  {
                    path: 'users',
                    lazy: async () => ({
                      Component: (await import('@/features/admin/pages/AdminUsersPage'))
                        .AdminUsersPage,
                    }),
                  },
                  {
                    path: 'audit',
                    lazy: async () => ({
                      Component: (await import('@/features/admin/pages/AdminAuditPage'))
                        .AdminAuditPage,
                    }),
                  },
                  {
                    path: 'stats',
                    lazy: async () => ({
                      Component: (await import('@/features/admin/pages/AdminStatsPage'))
                        .AdminStatsPage,
                    }),
                  },
                ],
              },
            ],
          },
          {
            element: <RequireGuest />,
            children: [
              {
                path: 'login',
                lazy: async () => ({
                  Component: (await import('@/features/auth/pages/LoginPage')).LoginPage,
                }),
              },
              {
                path: 'register',
                lazy: async () => ({
                  Component: (await import('@/features/auth/pages/RegisterPage')).RegisterPage,
                }),
              },
            ],
          },
          // Small and also used by the error boundary, so it ships with the shell.
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
