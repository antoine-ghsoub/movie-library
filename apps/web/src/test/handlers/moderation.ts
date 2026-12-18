import type { HttpHandler } from 'msw';

/**
 * Default MSW handlers for the moderation feature: the "happy path" answers its components need in
 * every test. Owned by the moderation feature. Override one case inside a test with
 * `server.use(http.get('/api/v1/...', () => HttpResponse.json(...)))`.
 */
export const moderationHandlers: HttpHandler[] = [];
