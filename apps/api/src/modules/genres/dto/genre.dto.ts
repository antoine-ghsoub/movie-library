import { ApiProperty } from '@nestjs/swagger';
import { GENRE_SLUGS, type GenreSlug } from '../../../common/domain.js';

/** A genre as embedded in a movie. */
export class GenreRefDto {
  @ApiProperty({ example: 'Science Fiction' })
  name!: string;

  @ApiProperty({ enum: GENRE_SLUGS, enumName: 'GenreSlug', example: 'science-fiction' })
  slug!: GenreSlug;
}

export class GenreDto extends GenreRefDto {
  @ApiProperty({ example: 15 })
  id!: number;
}

export class GenreListDto {
  @ApiProperty({ type: () => GenreDto, isArray: true })
  items!: GenreDto[];
}
