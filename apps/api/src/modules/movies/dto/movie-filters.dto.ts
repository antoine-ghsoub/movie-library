import { ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { GENRE_SLUGS, GENRES, MIN_MOVIE_YEAR, type GenreSlug } from '../../../common/domain.js';
import { PageQueryDto } from '../../../common/pagination/page.js';
import { ToArray, Trim } from '../../../common/validation/decorators.js';

/**
 * Sort keys for `GET /movies`. A leading `-` means descending.
 * - `popular`: most popular first (Wikipedia sitelinks), the default without `q`;
 * - `relevance`: best full-text match first, the default with `q`; only valid with `q`;
 * - `title` A-Z, `year` oldest first, `-year` newest first, `-rating` best rated first,
 *   `-created` most recently added first.
 */
export const MOVIE_SORTS = [
  'popular',
  'relevance',
  'title',
  'year',
  '-year',
  '-rating',
  '-created',
] as const;
export type MovieSort = (typeof MOVIE_SORTS)[number];

/** Upper bound for filter values (a filter is not a new movie, so no "current year + 5" rule). */
export const MAX_FILTER_YEAR = 2100;
/** Bounds of the runtime filters, in minutes (the movie form accepts the same range). */
export const MIN_FILTER_RUNTIME = 1;
export const MAX_FILTER_RUNTIME = 1000;

/**
 * Movie filters. The same names are used by `GET /movies`, by the SPA's URL and by the AI search
 * result, so an AI answer is applied exactly like a human's choice.
 */
export class MovieFiltersDto {
  @ApiPropertyOptional({
    description: 'Full-text search over title, original title, overview, directors and cast.',
    maxLength: 200,
    example: 'blade runner',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({
    description: 'Genre slugs; a movie must have all of them. Repeat it: `genre=drama&genre=war`.',
    enum: GENRE_SLUGS,
    enumName: 'GenreSlug',
    isArray: true,
    example: ['science-fiction'],
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @ArrayMaxSize(GENRES.length)
  @IsIn(GENRE_SLUGS, { each: true })
  genre?: GenreSlug[];

  @ApiPropertyOptional({ minimum: MIN_MOVIE_YEAR, maximum: MAX_FILTER_YEAR, example: 1990 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_MOVIE_YEAR)
  @Max(MAX_FILTER_YEAR)
  yearFrom?: number;

  @ApiPropertyOptional({ minimum: MIN_MOVIE_YEAR, maximum: MAX_FILTER_YEAR, example: 1999 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_MOVIE_YEAR)
  @Max(MAX_FILTER_YEAR)
  yearTo?: number;

  @ApiPropertyOptional({
    description: 'Minutes.',
    minimum: MIN_FILTER_RUNTIME,
    maximum: MAX_FILTER_RUNTIME,
    example: 90,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FILTER_RUNTIME)
  @Max(MAX_FILTER_RUNTIME)
  runtimeMin?: number;

  @ApiPropertyOptional({
    description: 'Minutes.',
    minimum: MIN_FILTER_RUNTIME,
    maximum: MAX_FILTER_RUNTIME,
    example: 120,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FILTER_RUNTIME)
  @Max(MAX_FILTER_RUNTIME)
  runtimeMax?: number;

  @ApiPropertyOptional({
    description:
      'Minimum average rating, 0 to 10, compared with the one-decimal `ratingAvg` the responses ' +
      'show. Any value above 0 leaves out unrated movies; 0 is no constraint.',
    minimum: 0,
    maximum: 10,
    example: 7,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(10)
  minRating?: number;

  @ApiPropertyOptional({
    description: 'Original language, one of the values listed by `GET /catalog/facets`.',
    maxLength: 40,
    example: 'English',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @Length(1, 40)
  language?: string;

  @ApiPropertyOptional({
    description: 'Person id: movies this person directed or acted in.',
    minimum: 1,
    example: 31,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  person?: number;

  @ApiPropertyOptional({
    description:
      'Sort order. Default: `relevance` when `q` is set, `popular` otherwise. ' +
      '`relevance` without `q` is a 400.',
    enum: MOVIE_SORTS,
    enumName: 'MovieSort',
  })
  @IsOptional()
  @IsIn(MOVIE_SORTS)
  sort?: MovieSort;
}

/** Query of `GET /movies`: the filters plus the shared cursor and limit. */
export class MovieListQueryDto extends IntersectionType(MovieFiltersDto, PageQueryDto) {}
