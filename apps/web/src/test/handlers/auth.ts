import type { HttpHandler } from 'msw';

/**
 * Default MSW handlers for the auth feature: the "happy path" answers its components need in
 * every test. Owned by the auth feature. Override one case inside a test with
 * `server.use(http.get('/api/v1/...', () => HttpResponse.json(...)))`.
 */
export const authHandlers: HttpHandler[] = [];
