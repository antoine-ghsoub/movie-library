// STUB from the web foundation: the movie-detail feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { useParams } from 'react-router';
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function MovieDetailPage() {
  const { id } = useParams();
  usePageTitle('Film');
  return (
    <section>
      <PageHeading>Film {id}</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
