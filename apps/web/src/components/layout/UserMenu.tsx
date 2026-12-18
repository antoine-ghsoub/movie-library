import { lazy, Suspense } from 'react';
import { Link, useLocation } from 'react-router';
import { secondaryNav, visibleNavItems } from '@/app/nav';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { loginPath } from '@/lib/redirect';

// Code-split: the dropdown (Radix menu and positioning) is only downloaded once signed in.
const AccountMenu = lazy(async () => ({
  default: (await import('@/components/layout/AccountMenu')).AccountMenu,
}));

const pending = <Skeleton className="size-10 rounded-full" />;

/**
 * Right-hand side of the desktop header. Anonymous visitors get the secondary pages and
 * "Sign in" (which returns them to this page afterwards); signed-in users get AccountMenu.
 */
export function UserMenu() {
  const { user, isLoading, hasRole } = useSession();
  const location = useLocation();

  if (isLoading) return pending;

  if (user) {
    return (
      <Suspense fallback={pending}>
        <AccountMenu user={user} />
      </Suspense>
    );
  }

  return (
    <div className="flex items-center gap-1">
      {visibleNavItems(secondaryNav, hasRole).map((item) => (
        <Button key={item.to} asChild variant="ghost" size="sm">
          <Link to={item.to}>{item.label}</Link>
        </Button>
      ))}
      <Button asChild size="sm" className="ml-1">
        <Link to={loginPath(location)}>Sign in</Link>
      </Button>
    </div>
  );
}
