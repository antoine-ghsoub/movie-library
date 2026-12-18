import { Film } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { MainNav } from '@/components/layout/MainNav';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { UserMenu } from '@/components/layout/UserMenu';
import { APP_NAME } from '@/lib/page-title';
import { DESKTOP_QUERY, useMediaQuery } from '@/lib/use-media-query';

// Code-split: the menu sheet (Radix dialog) is only downloaded on narrow screens.
const MobileNav = lazy(async () => ({
  default: (await import('@/components/layout/MobileNav')).MobileNav,
}));

/**
 * Sticky header: wordmark, navigation, theme and account. From md up the navigation sits in
 * the bar; below md it moves into a menu sheet. html `scroll-padding-top` keeps anchored
 * content clear of it.
 */
export function SiteHeader() {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);

  return (
    <header className="sticky top-0 z-40 h-header border-b border-border/80 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-full max-w-page items-center gap-3 px-4 sm:px-6 lg:gap-6">
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2 rounded-md font-display text-lg font-semibold tracking-tight"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
            <Film className="size-4" aria-hidden />
          </span>
          {APP_NAME}
        </Link>
        {isDesktop && <MainNav />}
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          {isDesktop ? (
            <UserMenu />
          ) : (
            <Suspense fallback={<span className="size-10" />}>
              <MobileNav />
            </Suspense>
          )}
        </div>
      </div>
    </header>
  );
}
