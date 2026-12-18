import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import { queryKeys } from '@/api/queries';

/** GET /movies/{id}: the film with its credits and the caller's own rating and watchlist flag. */
export function movieDetailQueryOptions(id: number) {
  return queryOptions({
    queryKey: queryKeys.movies.detail(id),
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/movies/{id}', { params: { path: { id } }, signal })),
  });
}

/** The `:id` of /movies/:id as the API accepts it (a positive integer), or null. */
export function parseMovieId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,15}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}

/** Catalog URL for one filter, e.g. `/?genre=drama` or `/?person=31`. */
export function catalogFilterPath(name: 'genre' | 'person', value: string | number): string {
  return `/?${new URLSearchParams({ [name]: String(value) })}`;
}

/** "1 h 57 min" for 117 minutes; "45 min" under an hour. */
export function formatRuntime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
