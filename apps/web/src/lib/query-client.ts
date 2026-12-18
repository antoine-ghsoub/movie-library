import { QueryClient } from '@tanstack/react-query';

/** The HTTP status carried by an API error (any error object with a numeric `status`). */
export function httpStatusOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    return typeof error.status === 'number' ? error.status : undefined;
  }
  return undefined;
}

/**
 * React Query defaults for the app:
 * - data is fresh for 60 s, so moving between pages does not refetch lists every time;
 * - failed requests are retried twice, except 4xx answers: asking again will not change a
 *   "not found", "forbidden" or validation error;
 * - mutations are never retried automatically (they may not be idempotent).
 */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        retry: (failureCount, error) => {
          const status = httpStatusOf(error);
          if (status !== undefined && status >= 400 && status < 500) return false;
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}
