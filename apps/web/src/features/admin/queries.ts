import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api, isAccountScopedQuery, queryKeys, unwrap, type UpdateUserInput } from '@/api';
import {
  writeAuditFilters,
  writeUserFilters,
  type AuditFilters,
  type UserFilters,
} from './filters';

/** Server state of the admin area. Conventions are in src/api/queries.ts. */

const firstPage = undefined as string | undefined;

export function usersQueryOptions(filters: UserFilters) {
  return infiniteQueryOptions({
    queryKey: queryKeys.admin.users(writeUserFilters(filters).toString()),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/admin/users', {
          params: { query: { ...filters, cursor: pageParam } },
          signal,
        }),
      ),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // Keep the current rows on screen while other filters load, instead of a skeleton flash.
    placeholderData: keepPreviousData,
  });
}

export function auditQueryOptions(filters: AuditFilters) {
  return infiniteQueryOptions({
    queryKey: queryKeys.admin.audit(writeAuditFilters(filters).toString()),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/v1/admin/audit-log', {
          params: { query: { ...filters, cursor: pageParam } },
          signal,
        }),
      ),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export const statsQueryOptions = queryOptions({
  queryKey: queryKeys.admin.stats,
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/admin/stats', { signal })),
});

/** How often the server figures refresh. React Query pauses this while the tab is hidden. */
export const RUNTIME_REFRESH_MS = 15_000;

export const runtimeQueryOptions = queryOptions({
  queryKey: queryKeys.admin.runtime,
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/admin/runtime', { signal })),
  refetchInterval: RUNTIME_REFRESH_MS,
});

/**
 * Every admin change is audited and may change the counts, so it refreshes the whole admin
 * family: users, audit log, stats.
 */
function useInvalidateAdmin() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
}

/** PATCH /admin/users/:id: a role change, or disabling/enabling the account. */
export function useUpdateUser() {
  const invalidateAdmin = useInvalidateAdmin();
  return useMutation({
    mutationFn: ({ id, changes }: { id: number; changes: UpdateUserInput }) =>
      unwrap(api.PATCH('/api/v1/admin/users/{id}', { params: { path: { id } }, body: changes })),
    onSuccess: invalidateAdmin,
  });
}

/** DELETE /admin/users/:id/sessions: signs the user out on every device. */
export function useRevokeSessions() {
  const invalidateAdmin = useInvalidateAdmin();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/v1/admin/users/{id}/sessions', { params: { path: { id } } })),
    onSuccess: invalidateAdmin,
  });
}

/**
 * POST /admin/reset-demo. The catalog, ratings, reviews, watchlists and other members change
 * underneath every screen, so everything that depends on the account is fetched again.
 */
export function useResetDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/admin/reset-demo')),
    onSuccess: () => queryClient.invalidateQueries({ predicate: isAccountScopedQuery }),
  });
}

/** Content-Disposition: attachment; filename="movielib-export-2026-12-18.json". */
export function fileNameFromDisposition(header: string | null): string | null {
  const match = /filename="([^"]+)"/i.exec(header ?? '');
  return match?.[1] ?? null;
}

const FALLBACK_EXPORT_NAME = 'movielib-export.json';

/** Downloads the JSON export and hands it to the browser as a file, under the server's name. */
export function useDownloadExport() {
  return useMutation({
    mutationFn: async () => {
      const call = api.GET('/api/v1/admin/export', { parseAs: 'blob' });
      const blob = await unwrap(call);
      const { response } = await call;
      const fileName =
        fileNameFromDisposition(response.headers.get('Content-Disposition')) ??
        FALLBACK_EXPORT_NAME;
      saveBlob(blob, fileName);
      return fileName;
    },
  });
}

/** A Blob URL and an `<a download>`: works over plain HTTP, unlike the File System Access API. */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers still read the URL after click() returns; free the memory a little later.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
