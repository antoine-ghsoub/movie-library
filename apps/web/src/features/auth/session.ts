import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, unwrap } from '@/api/client';
import { describeApiError } from '@/api/problem';
import { isAccountScopedQuery, meQueryOptions, queryKeys } from '@/api/queries';
import type { User } from '@/api/types';
import { roleAtLeast, type Role } from '@/lib/roles';
import { showToast } from '@/lib/toast';

/**
 * The signed-in user, from GET /api/v1/auth/me, cached under `sessionQueryKey`. The root route
 * loads it before the first page renders. Sign-in, sign-out and an expired session (any 401)
 * update the cache directly. Tests set the user through `renderWithProviders(ui, { user })`.
 */
export type SessionUser = User;

export interface Session {
  user: SessionUser | null;
  /** True until the first answer about the session arrives. */
  isLoading: boolean;
  role: Role | null;
  /** True when the user is signed in with `minRole` or a more privileged role. */
  hasRole: (minRole: Role) => boolean;
}

export const sessionQueryKey = queryKeys.me;
export const sessionQueryOptions = meQueryOptions;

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

/** Puts `user` (or nobody) in the session and refreshes everything that depends on the account. */
async function switchAccount(queryClient: QueryClient, user: SessionUser | null) {
  queryClient.setQueryData(sessionQueryKey, user);
  // Reset rather than invalidate: no screen may keep showing the previous account's data
  // (watchlist flags, own reviews) while the new answers load.
  await queryClient.resetQueries({ predicate: isAccountScopedQuery });
}

/**
 * For the sign-in and sign-up pages: call it with the `user` from the API's answer. The guest
 * guard on those pages then sends the user on to `?next=` or the catalog.
 */
export function useCompleteSignIn() {
  const queryClient = useQueryClient();
  return useCallback((user: SessionUser) => switchAccount(queryClient, user), [queryClient]);
}

/**
 * Sign-out happens in two steps. useSignOut ends the server session and navigates to the
 * catalog, marking that navigation with a token in its history state; useSignOutCompletion, in
 * the root layout, forgets the user once the catalog has rendered. Forgetting the user any
 * earlier, while a protected page is still on screen, would make its guard redirect to /login.
 * (A synchronous navigation is not enough: a lazily loaded page can still render a moment late.)
 */
const SIGN_OUT_STATE = 'movielib:signOut';
let pendingSignOut: string | null = null;

/**
 * Signs out (POST /auth/logout), returns to the catalog and forgets everything cached for the
 * account. On failure the user stays signed in and a toast says why. Works inside the app's
 * routes (the root layout completes it).
 */
export function useSignOut() {
  const navigate = useNavigate();

  return useCallback(async () => {
    try {
      await unwrap(api.POST('/api/v1/auth/logout'));
    } catch (error) {
      showToast('error', 'You are still signed in.', { description: describeApiError(error) });
      return;
    }
    // Not crypto.randomUUID: the demo runs over plain HTTP, which is not a secure context.
    const token = `${Date.now()}-${Math.random()}`;
    pendingSignOut = token;
    await navigate('/', { state: { [SIGN_OUT_STATE]: token } });
  }, [navigate]);
}

/** Root layout only: completes a sign-out once the page it navigated to has rendered. */
export function useSignOutCompletion() {
  const location = useLocation();
  const queryClient = useQueryClient();

  useEffect(() => {
    const state: unknown = location.state;
    const token =
      typeof state === 'object' && state !== null
        ? (state as Record<string, unknown>)[SIGN_OUT_STATE]
        : undefined;
    // The module variable makes it one-shot: Back or a reload onto this entry does nothing.
    if (token === undefined || token !== pendingSignOut) return;
    pendingSignOut = null;
    void switchAccount(queryClient, null);
    showToast('message', 'You are signed out.');
  }, [location, queryClient]);
}

/**
 * Turns the app anonymous when the API answers 401 to a signed-in user (the session expired or
 * an admin ended it). Route guards then ask for a sign-in. Mounted once, by AppProviders.
 */
export function handleSessionExpired(queryClient: QueryClient) {
  if (!queryClient.getQueryData(sessionQueryKey)) return;
  void switchAccount(queryClient, null);
  showToast('message', 'Your session has ended.', {
    description: 'Sign in again to continue.',
  });
}
