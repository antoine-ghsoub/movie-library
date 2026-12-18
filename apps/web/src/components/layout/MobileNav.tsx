import { LogIn, LogOut, Menu } from 'lucide-react';
import { useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { primaryNav, secondaryNav, visibleNavItems, type NavItem } from '@/app/nav';
import { AccountSummary } from '@/components/layout/AccountSummary';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { useSession, useSignOut } from '@/features/auth/session';
import { loginPath } from '@/lib/redirect';
import { cn } from '@/lib/utils';

const linkClasses = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-11 items-center gap-3 rounded-lg px-3 text-base font-medium motion-colors',
    '[&_svg]:size-5 [&_svg]:shrink-0',
    isActive
      ? 'bg-highlight text-foreground [&_svg]:text-primary'
      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
  );

/**
 * Below md the whole navigation, and the account, live in a sheet opened from a menu button.
 * Loaded on demand by SiteHeader.
 */
export function MobileNav() {
  const { user, hasRole } = useSession();
  const signOut = useSignOut();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  // Closing because a link was followed: focus then goes to the new page's heading (see
  // RouteAnnouncer), not back to the menu button.
  const navigatingRef = useRef(false);

  function closeForNavigation() {
    navigatingRef.current = true;
    setOpen(false);
  }

  function renderLinks(items: NavItem[]) {
    return (
      <ul className="grid gap-1">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={linkClasses}
              onClick={closeForNavigation}
            >
              <item.icon aria-hidden />
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Menu">
          <Menu className="size-5" aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="gap-0"
        onCloseAutoFocus={(event) => {
          if (navigatingRef.current) event.preventDefault();
          navigatingRef.current = false;
        }}
      >
        <SheetHeader>
          <SheetTitle>Menu</SheetTitle>
          <SheetDescription className="sr-only">Site navigation and account</SheetDescription>
        </SheetHeader>
        <nav aria-label="Main" className="grid gap-4 px-3">
          {renderLinks(visibleNavItems(primaryNav, hasRole))}
          <Separator />
          {renderLinks(visibleNavItems(secondaryNav, hasRole))}
        </nav>
        <SheetFooter className="border-t border-border">
          {user ? (
            <>
              <AccountSummary user={user} />
              <Button
                variant="outline"
                className="mt-2"
                onClick={() => {
                  closeForNavigation();
                  void signOut();
                }}
              >
                <LogOut aria-hidden />
                Sign out
              </Button>
            </>
          ) : (
            <Button asChild>
              <NavLink to={loginPath(location)} onClick={closeForNavigation}>
                <LogIn aria-hidden />
                Sign in
              </NavLink>
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
