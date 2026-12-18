import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { onSessionExpired } from '@/api/client';
import { handleSessionExpired } from '@/features/auth/session';

// Code-split: toasts only follow user actions, so the toast outlet loads after first paint.
// Sonner replays toasts raised before its outlet mounted, so none are lost.
const LazyToaster = lazy(async () => ({
  default: (await import('@/components/ui/sonner')).Toaster,
}));

/** A 401 from the API, anywhere, makes the whole app anonymous. */
function SessionExpiryListener({ queryClient }: { queryClient: QueryClient }) {
  useEffect(() => onSessionExpired(() => handleSessionExpired(queryClient)), [queryClient]);
  return null;
}

/**
 * App-wide context: the server-state cache, session expiry handling and the toast outlet. The
 * router goes inside (see main.tsx); tests use the same component (src/test/render.tsx) with an
 * eagerly loaded `toaster`.
 */
export function AppProviders({
  queryClient,
  toaster,
  children,
}: {
  queryClient: QueryClient;
  /** Replaces the lazily loaded toast outlet. */
  toaster?: ReactNode;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionExpiryListener queryClient={queryClient} />
      {children}
      {toaster ?? (
        <Suspense fallback={null}>
          <LazyToaster />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}
