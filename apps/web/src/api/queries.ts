import { queryOptions, useQuery, type Query } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { Meta, User } from '@/api/types';

/**
 * Server state conventions. Everything the app shows from the API goes through React Query.
 *
 * QUERIES. Keep a `queryOptions` factory next to the feature that uses it, with a key from
 * `queryKeys` below and a queryFn that passes React Query's `signal` and `unwrap`s the result:
 *
 *   export const movieQueryOptions = (id: number) =>
 *     queryOptions({
 *       queryKey: queryKeys.movies.detail(id),
 *       queryFn: ({ signal }) =>
 *         unwrap(api.GET('/api/v1/movies/{id}', { params: { path: { id } }, signal })),
 *     });
 *
 * Lists use useInfiniteQuery with `initialPageParam: undefined as string | undefined` and
 * `getNextPageParam: (page) => page.nextCursor ?? undefined`. Catalog lists take their query from
 * `toMovieListQuery(filters, { cursor })` (features/catalog/filters.ts): it leaves out unset
 * values and the default sort, because the API rejects unknown or meaningless parameters.
 *
 * MUTATIONS. `unwrap` in the mutationFn, then on success either invalidate the affected keys
 * (catalog and review changes) or update the cache optimistically and roll back in onError
 * (watchlist, rating). Validation errors go onto the form with `mapServerErrors`:
 *
 *   const mutation = useMutation({
 *     mutationFn: (body: CreateMovieInput) => unwrap(api.POST('/api/v1/movies', { body })),
 *     onSuccess: (movie) => {
 *       void queryClient.invalidateQueries({ queryKey: queryKeys.movies.all });
 *       void navigate(`/movies/${movie.id}`);
 *     },
 *     onError: (error) => setFormMessage(mapServerErrors(error, form).formMessage),
 *   });
 *
 * Errors are always ApiError (src/api/error.ts). Queries are not retried on 4xx (see
 * lib/query-client.ts). A 401 anywhere ends the session for the whole app (src/api/client.ts).
 * For a toast, use `describeApiError(error)` from src/api/problem.ts.
 *
 * KEYS. Every key starts with its resource, so one prefix invalidates a whole family:
 * `invalidateQueries({ queryKey: queryKeys.movies.all })` refreshes every list, detail and
 * review page of the catalog. Keys only hold serializable values; lists put their URL search
 * string in the key, so filters that give the same URL share a cache entry.
 */
export const queryKeys = {
  /** GET /auth/me: the signed-in user or null. Read it through useSession(). */
  me: ['me'] as const,
  /** GET /meta: app settings. Read it through useMeta(). */
  meta: ['meta'] as const,
  movies: {
    all: ['movies'] as const,
    lists: ['movies', 'list'] as const,
    /** `search` is serializeFilters(filters).toString(); see filtersToQueryKey. */
    list: (search: string) => ['movies', 'list', search] as const,
    detail: (id: number) => ['movies', 'detail', id] as const,
    reviews: (id: number) => ['movies', 'detail', id, 'reviews'] as const,
  },
  catalog: {
    facets: ['catalog', 'facets'] as const,
    genres: ['catalog', 'genres'] as const,
  },
  people: {
    search: (q: string) => ['people', 'search', q] as const,
    detail: (id: number) => ['people', 'detail', id] as const,
  },
  watchlist: ['watchlist'] as const,
  moderation: {
    all: ['moderation'] as const,
    queue: (status: 'visible' | 'hidden' | 'all') => ['moderation', 'queue', status] as const,
  },
  admin: {
    all: ['admin'] as const,
    users: (search: string) => ['admin', 'users', search] as const,
    audit: (search: string) => ['admin', 'audit', search] as const,
    stats: ['admin', 'stats'] as const,
    runtime: ['admin', 'runtime'] as const,
  },
} as const;

/**
 * Queries that do not depend on who is signed in. Every other query is reset when the user
 * signs in, signs out or loses the session, so nobody sees another account's data.
 */
const ACCOUNT_INDEPENDENT = new Set<unknown>([queryKeys.me[0], queryKeys.meta[0]]);

export function isAccountScopedQuery(query: Query): boolean {
  return !ACCOUNT_INDEPENDENT.has(query.queryKey[0]);
}

export const meQueryOptions = queryOptions({
  queryKey: queryKeys.me,
  queryFn: async ({ signal }): Promise<User | null> =>
    (await unwrap(api.GET('/api/v1/auth/me', { signal }))).user,
  // Sign-in, sign-out and 401 answers update the cache directly. Checking again when the tab
  // regains focus after a while notices a sign-out made in another tab.
  staleTime: 5 * 60_000,
});

export const metaQueryOptions = queryOptions({
  queryKey: queryKeys.meta,
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/meta', { signal })),
  // Server settings: they only change with a restart.
  staleTime: Infinity,
});

/** Used before GET /meta has answered; the root loader makes that a short moment in practice. */
const META_BEFORE_LOAD: Meta = {
  aiEnabled: false,
  registrationEnabled: false,
  demoAccounts: [],
  posters: 'remote',
  version: 'unknown',
  gitSha: 'unknown',
};

/**
 * App settings from GET /meta: whether Ask AI and sign-up are offered, the demo accounts to show
 * on the sign-in page, the poster mode and the running version. The root route loads them
 * before the first page renders, so this never waits.
 */
export function useMeta(): Meta {
  return useQuery(metaQueryOptions).data ?? META_BEFORE_LOAD;
}
