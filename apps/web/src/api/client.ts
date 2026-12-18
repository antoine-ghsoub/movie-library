import type { paths } from '@movielib/api-client';
import createClient from 'openapi-fetch';

/**
 * Typed HTTP client for the API. Paths, parameters and response bodies are checked against
 * the OpenAPI document, e.g. `const { data } = await api.GET('/health')`.
 * Requests are same-origin: the Vite dev server proxies them, and in production the API
 * serves this app.
 */
export const api = createClient<paths>();
