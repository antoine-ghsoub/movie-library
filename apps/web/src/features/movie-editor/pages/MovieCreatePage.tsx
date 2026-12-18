// STUB from the web foundation: the movie-editor feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function MovieCreatePage() {
  usePageTitle('Add a film');
  return (
    <section>
      <PageHeading>Add a film</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
