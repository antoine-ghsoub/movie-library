// URL paths the platform layer treats specially. Shared by the security headers, the static
// site and the request logger so that all three agree on what each path is.

/** The JSON API (every version lives below it). */
export const API_PATH = '/api';

/** Swagger UI and the raw OpenAPI document (see setupSwaggerUi). */
export const DOCS_PATH = '/docs';

/** Container probes: polled every few seconds, so never logged. */
export const PROBE_PATHS = ['/health', '/ready'];

/** Paths the API answers itself: never served from the SPA build, never given index.html. */
export const API_OWNED_PATHS = [API_PATH, DOCS_PATH, ...PROBE_PATHS];

/**
 * True when `path` is `prefix` itself or lies below it (`/docs`, `/docs/`, `/docs/x`, but not
 * `/docsx`). Case-insensitive, because Express routes case-insensitively by default.
 */
export function isUnder(path: string, prefix: string): boolean {
  const lower = path.toLowerCase();
  return lower === prefix || lower.startsWith(`${prefix}/`);
}

export function isUnderAny(path: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => isUnder(path, prefix));
}
