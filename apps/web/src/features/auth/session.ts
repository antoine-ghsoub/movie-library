import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { roleAtLeast, type Role } from '@/lib/roles';

/**
 * The signed-in user, read from the React Query cache under `sessionQueryKey`.
 *
 * STAGE A STUB: the query below always resolves to "anonymous". The foundation's Stage B
 * replaces `sessionQueryOptions` with a call to GET /auth/me and `useSignOut` with
 * POST /auth/logout. The exported names and return shapes stay the same, so code written
 * against them now keeps working. Tests set the user through `renderWithProviders(ui, { user })`.
 */
export interface SessionUser {
  id: number;
  email: string;
  displayName: string;
  role: Role;
  /** A shared demo account (member@demo.local, editor@demo.local, ...). */
  isDemo: boolean;
}

export interface Session {
  user: SessionUser | null;
  /** True until the first answer about the session arrives. */
  isLoading: boolean;
  role: Role | null;
  /** True when the user is signed in with `minRole` or a more privileged role. */
  hasRole: (minRole: Role) => boolean;
}

export const sessionQueryKey = ['session'] as const;

export const sessionQueryOptions = queryOptions({
  queryKey: sessionQueryKey,
  queryFn: async (): Promise<SessionUser | null> => null,
  // The session only changes through sign-in, sign-out or a 401, which update the cache.
  staleTime: Infinity,
});

export function useSession(): Session {
  const { data, isPending } = useQuery(sessionQueryOptions);
  const user = data ?? null;
  const role = user?.role ?? null;

  return useMemo(
    () => ({
      user,
      isLoading: isPending,
      role,
      hasRole: (minRole: Role) => roleAtLeast(role, minRole),
    }),
    [user, isPending, role],
  );
}

/** Signs out, forgets everything cached for the user and returns to the catalog. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useCallback(async () => {
    // STAGE A STUB: Stage B calls POST /auth/logout first.
    // Leave the page before forgetting the user: on a protected page, clearing the session
    // first would make its guard redirect to /login instead.
    await navigate('/');
    queryClient.setQueryData(sessionQueryKey, null);
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionQueryKey[0] });
  }, [queryClient, navigate]);
}
