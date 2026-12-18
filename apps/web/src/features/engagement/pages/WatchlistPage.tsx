// STUB from the web foundation: the engagement feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function WatchlistPage() {
  usePageTitle('Watchlist');
  return (
    <section>
      <PageHeading>Your watchlist</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
