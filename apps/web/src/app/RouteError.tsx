import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { StatusPage } from '@/pages/StatusPage';

/** A lazy page chunk failed to download, typically because a new version was deployed. */
function isChunkLoadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(
      error.message,
    )
  );
}

function ErrorContent() {
  const error = useRouteError();

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

  const chunkFailed = isChunkLoadError(error);
  return (
    <StatusPage
      eyebrow={isRouteErrorResponse(error) ? `Error ${error.status}` : 'Error'}
      title={chunkFailed ? 'This page could not load' : 'Something went wrong'}
      actions={
        <>
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
          <Button asChild variant="outline">
            <Link to="/" reloadDocument>
              Go to the catalog
            </Link>
          </Button>
        </>
      }
    >
      <p>
        {chunkFailed
          ? 'The app may have been updated while you were using it. Reloading usually fixes this.'
          : 'An unexpected error stopped this page. Reloading may help; if not, try again later.'}
      </p>
    </StatusPage>
  );
}

/** Error boundary for pages: the header stays, the error replaces the page content. */
export function RouteErrorBoundary() {
  return <ErrorContent />;
}

/**
 * Last-resort boundary for errors in the shell itself. It renders without the header, so it
 * brings its own main landmark.
 */
export function RootErrorBoundary() {
  return (
    <main id="main" tabIndex={-1} className="mx-auto max-w-page px-4 focus:outline-none">
      <ErrorContent />
    </main>
  );
}
