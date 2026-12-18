// STUB from the web foundation: the auth feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it.
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

export function LoginPage() {
  usePageTitle('Sign in');
  return (
    <section>
      <PageHeading>Sign in</PageHeading>
      <p className="mt-2 text-muted-foreground">Coming soon.</p>
    </section>
  );
}
