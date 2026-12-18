import type { HttpHandler } from 'msw';
import { testMeta } from '../fixtures';
import { mockApi } from '../msw';

/**
 * GET /meta, owned by the web foundation. renderWithProviders seeds it in the cache (option
 * `meta`), so this answers only when a test invalidates or removes it.
 */
export const metaHandlers: HttpHandler[] = [mockApi.get('/api/v1/meta', () => testMeta)];
