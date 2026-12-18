import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { StatusPage } from '@/pages/StatusPage';

/** Shown for any URL that matches no route, and when a page reports a 404. */
export function NotFoundPage() {
  return (
    <StatusPage
      eyebrow="Error 404"
      title="This reel is missing"
      pageTitle="Page not found"
      actions={
        <Button asChild>
          <Link to="/">Browse the catalog</Link>
        </Button>
      }
    >
      <p>The page you asked for does not exist, or it has moved.</p>
    </StatusPage>
  );
}
