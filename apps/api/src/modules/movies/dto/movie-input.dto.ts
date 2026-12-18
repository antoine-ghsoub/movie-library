import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  GENRE_SLUGS,
  MIN_MOVIE_YEAR,
  POSTER_HOSTS,
  type GenreSlug,
} from '../../../common/domain.js';
import {
  CodePointLength,
  ExclusiveWith,
  IsPosterUrl,
  IsReleaseYear,
  Trim,
} from '../../../common/validation/decorators.js';

/**
 * A director or cast member in the movie form: either an existing person (`{ id }`) or a name
 * (`{ name }`), which reuses the person with exactly that name (case-insensitive) or creates one.
 */
export class CreditInputDto {
  @ApiPropertyOptional({
    description: 'Existing person id. Give id or name, not both.',
    example: 31,
  })
  // Checked when given, and also when name is missing, so that `{}` reports "id must be ...".
  @ValidateIf((credit: CreditInputDto) => credit.id !== undefined || credit.name === undefined)
  @IsInt()
  @Min(1)
  @ExclusiveWith('name')
  id?: number;

  @ApiPropertyOptional({
    description: 'Person name, to reuse or create. Give id or name, not both.',
    minLength: 1,
    maxLength: 200,
    example: 'Denis Villeneuve',
  })
  @ValidateIf((credit: CreditInputDto) => credit.name !== undefined || credit.id === undefined)
  @Trim()
  @IsString()
  @CodePointLength(1, 200)
  name?: string;
}

/** Body of `POST /movies`. Optional fields may be omitted or null. */
export class CreateMovieDto {
  @ApiProperty({ minLength: 1, maxLength: 200, example: 'Arrival' })
  @Trim()
  @IsString()
  @CodePointLength(1, 200)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true, minLength: 1, maxLength: 200 })
  @IsOptional()
  @Trim()
  @IsString()
  @CodePointLength(1, 200)
  originalTitle?: string | null;

  @ApiProperty({
    minimum: MIN_MOVIE_YEAR,
    description: 'From 1888 to five years after the current year.',
    example: 2016,
  })
  @IsReleaseYear()
  year!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 1000, example: 116 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  runtimeMinutes?: number | null;

  @ApiProperty({ minLength: 1, maxLength: 5000, example: 'A linguist works with the military.' })
  @Trim()
  @IsString()
  @CodePointLength(1, 5000)
  overview!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      `https URL of the poster image, on one of these hosts: ${POSTER_HOSTS.join(', ')} ` +
      '(Wikimedia, where the catalog posters come from). No user name, password or port.',
    maxLength: 2048,
    example: 'https://upload.wikimedia.org/wikipedia/en/d/df/Arrival%2C_Movie_Poster.jpg',
  })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @IsPosterUrl()
  @MaxLength(2048)
  posterUrl?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: 40,
    example: 'English',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @CodePointLength(1, 40)
  language?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: 60,
    example: 'United States',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @CodePointLength(1, 60)
  country?: string | null;

  @ApiProperty({
    enum: GENRE_SLUGS,
    enumName: 'GenreSlug',
    isArray: true,
    minItems: 1,
    maxItems: 4,
    example: ['science-fiction', 'drama'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsIn(GENRE_SLUGS, { each: true })
  genreSlugs!: GenreSlug[];

  @ApiProperty({ type: () => CreditInputDto, isArray: true, minItems: 1, maxItems: 3 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => CreditInputDto)
  directors!: CreditInputDto[];

  @ApiProperty({
    type: () => CreditInputDto,
    isArray: true,
    maxItems: 8,
    description: 'In billing order; may be empty.',
  })
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => CreditInputDto)
  cast!: CreditInputDto[];
}

/**
 * Body of `PATCH /movies/:id`: any subset of the create fields. Arrays replace the whole list.
 * `skipNullProperties: false` keeps null out of required fields (`title: null` is a 400), while
 * the nullable ones (originalTitle, runtimeMinutes, posterUrl, language, country) accept null
 * to clear the value.
 */
export class UpdateMovieDto extends PartialType(CreateMovieDto, { skipNullProperties: false }) {}
