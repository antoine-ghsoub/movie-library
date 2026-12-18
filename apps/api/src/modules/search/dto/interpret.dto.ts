import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { Trim } from '../../../common/validation/decorators.js';
import { MovieFiltersDto } from '../../movies/dto/movie-filters.dto.js';

export class InterpretRequestDto {
  @ApiProperty({ minLength: 1, maxLength: 300, example: '90s sci-fi under two hours' })
  @Trim()
  @IsString()
  @Length(1, 300)
  query!: string;
}

export const INTERPRET_SOURCES = ['ai', 'fallback'] as const;
export type InterpretSource = (typeof INTERPRET_SOURCES)[number];

/**
 * Why the fallback was used:
 * - `ai_timeout`: the model did not answer in time;
 * - `ai_unavailable`: the AI endpoint could not be reached or failed;
 * - `ai_busy`: the AI endpoint or our own global quota is saturated;
 * - `ai_invalid`: the model answered something unusable;
 * - `ai_disabled`: AI search is switched off on this server.
 */
export const AI_NOTICES = [
  'ai_timeout',
  'ai_unavailable',
  'ai_busy',
  'ai_invalid',
  'ai_disabled',
] as const;
export type AiNotice = (typeof AI_NOTICES)[number];

/**
 * The interpretation of a sentence as catalog filters. The SPA applies `filters` through the
 * normal `GET /movies`, so AI output reaches the database only through the validated query.
 */
export class InterpretResultDto {
  @ApiProperty({
    type: () => MovieFiltersDto,
    description: 'Filters to apply; same names as the `GET /movies` query. Absent means unset.',
  })
  filters!: MovieFiltersDto;

  @ApiProperty({
    description: 'One sentence for the user on how the query was understood.',
    example: 'Science fiction from 1990 to 1999, at most 120 minutes.',
  })
  explanation!: string;

  @ApiProperty({
    enum: INTERPRET_SOURCES,
    enumName: 'InterpretSource',
    description: '`fallback`: the AI was not used and `filters` is a plain text search.',
    example: 'ai',
  })
  source!: InterpretSource;

  @ApiProperty({
    enum: AI_NOTICES,
    enumName: 'AiNotice',
    nullable: true,
    description: 'Why the fallback was used; null when `source` is `ai`.',
    example: null,
  })
  notice!: AiNotice | null;
}
