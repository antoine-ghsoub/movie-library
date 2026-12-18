import type { paths } from '@movielib/api-client';
import createClient, { type Middleware } from 'openapi-fetch';
import { ApiError, apiErrorFromResponse } from '@/api/error';

/**
 * Typed HTTP client for the API. Paths (with their `/api/v1` prefix), parameters and bodies
 * are checked against the OpenAPI document:
 *
 *   const movie = await unwrap(api.GET('/api/v1/movies/{id}', { params: { path: { id } }, signal }));
 *
 * Requests go to this page's own origin: the Vite dev server proxies them, and in production the
 * API serves this app. An absolute base URL also lets the same code run under Node in tests.
 * The client never adds parameters of its own: the API answers 400 to any unknown key.
 */
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  // Look fetch up on every call rather than once at import, so a fetch installed later (the
  // mock API in tests) is used.
  fetch: (request) => globalThis.fetch(request),
});

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** The API's CSRF check: unsafe methods must carry this header (a form post cannot set it). */
const csrfHeader: Middleware = {
  onRequest({ request }) {
    if (UNSAFE_METHODS.has(request.method)) {
      request.headers.set('X-Requested-With', 'XMLHttpRequest');
    }
    return request;
  },
};

/** 401 on these means "wrong credentials", not "your session ended". */
const CREDENTIAL_PATHS = new Set(['/api/v1/auth/login']);

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

/**
 * Called whenever the API answers 401 to a signed-in request: the session cookie expired or was
 * revoked. AppProviders subscribes once and turns the app anonymous; route guards then send
 * the user to sign in. Returns the unsubscribe function.
 */
export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

const sessionExpiry: Middleware = {
  onResponse({ response, schemaPath }) {
    if (response.status === 401 && !CREDENTIAL_PATHS.has(schemaPath)) {
      for (const listener of sessionExpiredListeners) listener();
    }
    return response;
  },
};

api.use(csrfHeader, sessionExpiry);

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

type Result = { data?: unknown; error?: unknown; response: Response };
/** The success body of a call; `void` for endpoints that answer 204 No Content. */
export type DataOf<R extends Result> = [NonNullable<R['data']>] extends [never]
  ? void
  : NonNullable<R['data']>;

/**
 * Turns an openapi-fetch result into its data, or throws an ApiError. Use it in every queryFn
 * and mutationFn so error handling is the same everywhere:
 *
 *   queryFn: ({ signal }) => unwrap(api.GET('/api/v1/meta', { signal })),
 *   mutationFn: (body: ReviewInput) =>
 *     unwrap(api.POST('/api/v1/movies/{id}/reviews', { params: { path: { id } }, body })),
 */
export async function unwrap<R extends Result>(call: Promise<R>): Promise<DataOf<R>> {
  let result: R;
  try {
    result = await call;
  } catch (error) {
    // Let cancellation through untouched; anything else thrown by fetch means no answer.
    if (isAbortError(error)) throw error;
    throw new ApiError({ status: 0, cause: error });
  }
  if (!result.response.ok) throw apiErrorFromResponse(result.response, result.error);
  return result.data as DataOf<R>;
}
