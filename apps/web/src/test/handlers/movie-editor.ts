import type { HttpHandler } from 'msw';

/**
 * Default MSW handlers for the movie-editor feature: the "happy path" answers its components need in
 * every test. Owned by the movie-editor feature. Override one case inside a test with
 * `server.use(mockApi.get('/api/v1/...', () => body))`; build handlers here with `mockApi` from
 * src/test/msw.ts, which checks paths and bodies against the API contract.
 */
export const movieEditorHandlers: HttpHandler[] = [];
