import type { components, paths } from '@movielib/api-client';

/**
 * Friendly names for the generated API types (packages/api-client, from the OpenAPI document).
 * Import them from '@/api'. When the contract changes, `pnpm gen:api` regenerates the source
 * and these names follow.
 */
type Schemas = components['schemas'];

/** A list page from any paginated endpoint: pass `nextCursor` back as `cursor` for the next. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  /** Items matching the filters, across all pages. */
  total: number;
}

// Accounts and app settings
export type User = Schemas['UserDto'];
export type Role = Schemas['Role'];
export type Meta = Schemas['MetaDto'];
export type DemoAccount = Schemas['DemoAccountDto'];
export type PosterMode = Schemas['PosterMode'];
export type LoginInput = Schemas['LoginDto'];
export type RegisterInput = Schemas['RegisterDto'];
export type ChangePasswordInput = Schemas['ChangePasswordDto'];

// Catalog
export type MovieSummary = Schemas['MovieSummaryDto'];
export type MovieDetail = Schemas['MovieDetailDto'];
export type MovieRef = Schemas['MovieRefDto'];
export type MovieFilters = Schemas['MovieFiltersDto'];
export type MovieSort = Schemas['MovieSort'];
/** Query of GET /api/v1/movies: the filters plus `cursor` and `limit`. */
export type MovieListQuery = NonNullable<paths['/api/v1/movies']['get']['parameters']['query']>;
export type CreateMovieInput = Schemas['CreateMovieDto'];
export type UpdateMovieInput = Schemas['UpdateMovieDto'];
export type CreditInput = Schemas['CreditInputDto'];
export type Genre = Schemas['GenreDto'];
export type GenreRef = Schemas['GenreRefDto'];
export type GenreSlug = Schemas['GenreSlug'];
export type CatalogFacets = Schemas['CatalogFacetsDto'];
export type PersonRef = Schemas['PersonRefDto'];
export type PersonDetail = Schemas['PersonDetailDto'];
export type PosterLicense = Schemas['PosterLicense'];

// Engagement
export type Review = Schemas['ReviewDto'];
export type ReviewStatus = Schemas['ReviewStatus'];
export type ReviewInput = Schemas['ReviewInputDto'];
export type ModerationReview = Schemas['ModerationReviewDto'];
export type RatingInput = Schemas['RatingInputDto'];
export type RatingResult = Schemas['RatingResultDto'];
export type RatingAggregate = Schemas['RatingAggregateDto'];

// AI search
export type InterpretResult = Schemas['InterpretResultDto'];
export type AiNotice = Schemas['AiNotice'];
export type InterpretSource = Schemas['InterpretSource'];

// Admin
export type AdminUser = Schemas['AdminUserDto'];
export type UpdateUserInput = Schemas['UpdateUserDto'];
export type AuditEntry = Schemas['AuditEntryDto'];
export type AdminStats = Schemas['AdminStatsDto'];
export type AdminRuntime = Schemas['AdminRuntimeDto'];
export type AdminExport = Schemas['AdminExportDto'];

// Errors
/** RFC 9457 problem details, the body of every error answer (`application/problem+json`). */
export type Problem = Schemas['ProblemDto'];
/** One failed validation rule; `path` is dotted (`directors.0.name`) and may repeat. */
export type ProblemFieldError = Schemas['ProblemFieldErrorDto'];

/** Every genre slug the API accepts, in its order. Checked against the contract below. */
export const GENRE_SLUGS = [
  'action',
  'adventure',
  'animation',
  'comedy',
  'crime',
  'documentary',
  'drama',
  'family',
  'fantasy',
  'history',
  'horror',
  'music',
  'mystery',
  'romance',
  'science-fiction',
  'thriller',
  'war',
  'western',
] as const satisfies readonly GenreSlug[];

/** Every sort key the API accepts. Checked against the contract below. */
export const MOVIE_SORTS = [
  'popular',
  'relevance',
  'title',
  'year',
  '-year',
  '-rating',
  '-created',
] as const satisfies readonly MovieSort[];

// Fails to compile when the contract gains a genre or sort key that the lists above lack: the
// error names the missing values.
type Expect<T extends true> = T;
type Missing<Union, Listed> = [Exclude<Union, Listed>] extends [never]
  ? true
  : Exclude<Union, Listed>;
export type ContractListsAreComplete = [
  Expect<Missing<GenreSlug, (typeof GENRE_SLUGS)[number]>>,
  Expect<Missing<MovieSort, (typeof MOVIE_SORTS)[number]>>,
];
