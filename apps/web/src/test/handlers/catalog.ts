import type { HttpHandler } from 'msw';
import {
  makeFacets,
  makeMovies,
  makePerson,
  movieListHandler,
} from '@/features/catalog/testing/catalog-fakes';
import { mockApi } from '../msw';

/**
 * Default MSW handlers for the catalog feature: the "happy path" answers its components need in
 * every test. Owned by the catalog feature. Override one case inside a test with
 * `server.use(mockApi.get('/api/v1/...', () => body))`; build handlers here with `mockApi` from
 * src/test/msw.ts, which checks paths and bodies against the API contract.
 *
 * Any page that renders the catalog (`/`) gets three films, the filter options and a person.
 */
export const catalogHandlers: HttpHandler[] = [
  movieListHandler(makeMovies(3)),
  mockApi.get('/api/v1/catalog/facets', () => makeFacets()),
  mockApi.get('/api/v1/people/{id}', ({ params }) => makePerson({ id: Number(params.id) })),
];
