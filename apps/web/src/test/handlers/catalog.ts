import type { HttpHandler } from 'msw';

/**
 * Default MSW handlers for the catalog feature: the "happy path" answers its components need in
 * every test. Owned by the catalog feature. Override one case inside a test with
 * `server.use(mockApi.get('/api/v1/...', () => body))`; build handlers here with `mockApi` from
 * src/test/msw.ts, which checks paths and bodies against the API contract.
 */
export const catalogHandlers: HttpHandler[] = [];
