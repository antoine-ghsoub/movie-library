import { ApiProperty } from '@nestjs/swagger';
import { GenreRefDto } from '../../genres/dto/genre.dto.js';

export class GenreFacetDto extends GenreRefDto {
  @ApiProperty({ description: 'Number of movies in this genre.', example: 57 })
  count!: number;
}

export class ValueCountDto {
  @ApiProperty({ example: 'English' })
  value!: string;

  @ApiProperty({ example: 312 })
  count!: number;
}

/** Smallest and largest value in the catalog; both null when the catalog is empty. */
export class NumberRangeDto {
  @ApiProperty({ type: Number, nullable: true, example: 1920 })
  min!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 2025 })
  max!: number | null;
}

/**
 * Filter options for the catalog UI. Counts cover every movie that is not deleted (they do not
 * change with the filters currently applied).
 */
export class CatalogFacetsDto {
  @ApiProperty({ type: () => GenreFacetDto, isArray: true, description: 'All 18 genres, by name.' })
  genres!: GenreFacetDto[];

  @ApiProperty({
    type: () => ValueCountDto,
    isArray: true,
    description: 'Languages, most common first.',
  })
  languages!: ValueCountDto[];

  @ApiProperty({ type: () => NumberRangeDto, description: 'Release years.' })
  years!: NumberRangeDto;

  @ApiProperty({ type: () => NumberRangeDto, description: 'Runtimes in minutes.' })
  runtime!: NumberRangeDto;
}
