// STUB from the web foundation: the auth feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function RegisterPage() {
  usePageTitle('Create an account');
  return (
    <section>
      <PageHeading>Create an account</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
