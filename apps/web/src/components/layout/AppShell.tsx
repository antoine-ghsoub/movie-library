import type { ReactNode } from 'react';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SkipLink } from '@/components/layout/SkipLink';

/**
 * Page frame: skip link, sticky header and the main landmark. There is deliberately no footer
 * (the catalog scrolls forever); credits live on /about, linked from the header.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <>
      <SkipLink />
      <SiteHeader />
      {/* tabIndex -1: the skip link and the route announcer can focus it from script. */}
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-page px-4 pt-6 pb-16 focus:outline-none sm:px-6 sm:pt-8"
      >
        {children}
      </main>
    </>
  );
}
