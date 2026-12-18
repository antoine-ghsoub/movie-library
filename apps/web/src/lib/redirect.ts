/**
 * The `next` parameter: where to go after signing in. It comes from the URL, so it is checked
 * before use; otherwise a crafted link could send someone to another site after login
 * ("open redirect").
 */

interface PathParts {
  pathname: string;
  search?: string;
  hash?: string;
}

/** "/login?next=%2Fwatchlist" for a page the visitor must sign in to see. */
export function loginPath(from?: PathParts): string {
  if (!from) return '/login';
  const next = `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`;
  if (next === '/' || next.startsWith('/login') || next.startsWith('/register')) return '/login';
  return `/login?next=${encodeURIComponent(next)}`;
}

/**
 * Returns `next` if it is a path on this site, otherwise `fallback`. Rejects absolute URLs,
 * protocol-relative URLs ("//evil.example"), backslash tricks ("/\evil.example") and control
 * characters.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return fallback;
  }
  // eslint-disable-next-line no-control-regex -- the point is to reject control characters.
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;
  return next;
}
