// The API layer for every feature: import from '@/api'. Conventions are in queries.ts.
export { api, onSessionExpired, unwrap, type DataOf } from './client';
export { ApiError, isApiError } from './error';
export { toMovieCardData } from './mappers';
export {
  describeApiError,
  firstErrorPerField,
  mapServerErrors,
  type MapServerErrorsOptions,
  type ServerErrorsResult,
} from './problem';
export {
  isAccountScopedQuery,
  meQueryOptions,
  metaQueryOptions,
  queryKeys,
  useMeta,
} from './queries';
export * from './types';
