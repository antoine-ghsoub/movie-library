// STUB from the web foundation: the catalog feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function HomePage() {
  usePageTitle('Browse');
  return (
    <section>
      <PageHeading>Browse the catalog</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
