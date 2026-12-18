import type { HttpHandler } from 'msw';

/**
 * Default MSW handlers for the movie-editor feature: the "happy path" answers its components need in
 * every test. Owned by the movie-editor feature. Override one case inside a test with
 * `server.use(http.get('/api/v1/...', () => HttpResponse.json(...)))`.
 */
export const movieEditorHandlers: HttpHandler[] = [];
