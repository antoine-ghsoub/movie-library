import type { HttpHandler } from 'msw';
import { mockApi } from '../msw';

/**
 * Default MSW handlers for the auth feature: the "happy path" answers its components need in
 * every test. Owned by the auth feature. Override one case inside a test with
 * `server.use(mockApi.post('/api/v1/auth/login', () => problem(401)))` (see src/test/msw.ts).
 *
 * renderWithProviders seeds the session in the cache, so GET /auth/me is only called when a
 * test invalidates it; it then answers "anonymous".
 */
export const authHandlers: HttpHandler[] = [
  mockApi.get('/api/v1/auth/me', () => ({ user: null })),
  mockApi.post('/api/v1/auth/logout', () => undefined),
];
