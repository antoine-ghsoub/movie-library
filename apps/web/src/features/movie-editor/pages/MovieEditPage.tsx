// STUB from the web foundation: the movie-editor feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { useParams } from 'react-router';
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function MovieEditPage() {
  const { id } = useParams();
  usePageTitle('Edit film');
  return (
    <section>
      <PageHeading>Edit film {id}</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
