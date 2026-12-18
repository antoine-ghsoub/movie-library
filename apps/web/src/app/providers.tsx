import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { lazy, Suspense, type ReactNode } from 'react';

// Code-split: toasts only follow user actions, so the toast outlet loads after first paint.
// Sonner replays toasts raised before its outlet mounted, so none are lost.
const Toaster = lazy(async () => ({
  default: (await import('@/components/ui/sonner')).Toaster,
}));

/**
 * App-wide context: the server-state cache and the toast outlet. The router goes inside (see
 * main.tsx); tests build the same tree in src/test/render.tsx.
 * Poster mode (PosterModeContext) keeps its default, real posters, until GET /meta is wired.
 */
export function AppProviders({
  queryClient,
  children,
}: {
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Suspense fallback={null}>
        <Toaster />
      </Suspense>
    </QueryClientProvider>
  );
}
