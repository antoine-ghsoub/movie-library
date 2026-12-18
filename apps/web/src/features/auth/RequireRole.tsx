import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { loginPath, safeNextPath } from '@/lib/redirect';
import type { Role } from '@/lib/roles';
import { ForbiddenPage } from '@/pages/ForbiddenPage';

function SessionPending() {
  return (
    <LoadingRegion label="Checking your access…">
      <Skeleton className="h-10 w-64" />
    </LoadingRegion>
  );
}

/**
 * Route guard, used as a layout route in src/app/router.tsx:
 * - anonymous visitors are sent to /login?next=<this page>;
 * - signed-in users below `minRole` see the 403 page in place (the URL stays);
 * - everyone else sees the page (`children`, or the nested routes through <Outlet />).
 * The API enforces the same rules; this only keeps people from reaching dead ends.
 */
export function RequireRole({ minRole, children }: { minRole: Role; children?: ReactNode }) {
  const { user, isLoading, hasRole } = useSession();
  const location = useLocation();

  if (isLoading) return <SessionPending />;
  if (!user) return <Navigate to={loginPath(location)} replace />;
  if (!hasRole(minRole)) return <ForbiddenPage requiredRole={minRole} />;
  return children ?? <Outlet />;
}

/**
 * For /login and /register: a signed-in user is sent on to `?next=` (if it is a path on this
 * site) or to the catalog. This also completes a sign-in: once the login or sign-up page passes
 * the API's user to `useCompleteSignIn()`, this guard redirects.
 */
export function RequireGuest({ children }: { children?: ReactNode }) {
  const { user, isLoading } = useSession();
  const location = useLocation();

  if (isLoading) return <SessionPending />;
  if (user) {
    const next = new URLSearchParams(location.search).get('next');
    return <Navigate to={safeNextPath(next)} replace />;
  }
  return children ?? <Outlet />;
}
