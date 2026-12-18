import { type Type } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type as TransformType } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { encodeCursor, type CursorValue } from './cursor.js';

export const DEFAULT_PAGE_LIMIT = 24;
export const MAX_PAGE_LIMIT = 60;

/** One page of a list. Every list endpoint returns this shape. */
export interface Page<T> {
  items: T[];
  /** Pass as `cursor` to get the next page; null on the last page. */
  nextCursor: string | null;
  /** Number of items matching the filters, across all pages. */
  total: number;
}

/** Query parameters shared by every list endpoint. Extend it in the endpoint's query DTO. */
export class PageQueryDto {
  @ApiPropertyOptional({
    description: 'Opaque cursor from the previous page (`nextCursor`). Omit for the first page.',
    maxLength: 1200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1200)
  cursor?: string;

  @ApiPropertyOptional({
    description: 'Page size.',
    minimum: 1,
    maximum: MAX_PAGE_LIMIT,
    default: DEFAULT_PAGE_LIMIT,
  })
  @IsOptional()
  @TransformType(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit: number = DEFAULT_PAGE_LIMIT;
}

/**
 * Swagger-friendly page class for an item DTO. Declare a named subclass, because the class name
 * becomes the schema name in the OpenAPI document:
 *
 *   export class MovieSummaryPage extends PageOf(MovieSummaryDto) {}
 *   @ApiOkResponse({ type: MovieSummaryPage })
 */
export function PageOf<T>(itemType: Type<T>) {
  abstract class PageDto implements Page<T> {
    @ApiProperty({ type: () => itemType, isArray: true })
    items!: T[];

    @ApiProperty({
      type: String,
      nullable: true,
      description: 'Cursor for the next page; null on the last page.',
      example: null,
    })
    nextCursor!: string | null;

    @ApiProperty({
      description: 'Number of items matching the filters, across all pages.',
      example: 42,
    })
    total!: number;
  }
  return PageDto;
}

export interface BuildPageOptions<T> {
  /** The page size the client asked for. */
  limit: number;
  /** Count of all matching rows (a separate COUNT query). */
  total: number;
  /** Sort key to stamp into the next cursor. */
  sort: string;
  /** Reads the keyset position of a row: its sort-column value and its id. */
  keyOf: (row: T) => { value: CursorValue; id: number };
}

/**
 * Turns rows fetched with `LIMIT limit + 1` into a page. The extra row is not returned; it only
 * proves that a next page exists, so the last page never carries a dangling cursor.
 *
 * Map the items to DTOs afterwards: `{ ...page, items: page.items.map(toDto) }`.
 */
export function buildPage<T>(rows: readonly T[], options: BuildPageOptions<T>): Page<T> {
  const items = rows.slice(0, options.limit);
  const last = items.at(-1);
  const nextCursor =
    rows.length > options.limit && last !== undefined
      ? encodeCursor({ sort: options.sort, ...options.keyOf(last) })
      : null;
  return { items, nextCursor, total: options.total };
}
