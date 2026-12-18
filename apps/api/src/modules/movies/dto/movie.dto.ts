import { ApiProperty } from '@nestjs/swagger';
import { POSTER_LICENSES, type PosterLicense } from '../../../common/domain.js';
import { PageOf } from '../../../common/pagination/page.js';
import { GenreRefDto } from '../../genres/dto/genre.dto.js';
import { PersonRefDto } from '../../people/dto/person-ref.dto.js';

/** A movie in a list (grid card). */
export class MovieSummaryDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'Blade Runner' })
  title!: string;

  @ApiProperty({ example: 1982 })
  year!: number;

  @ApiProperty({ type: Number, nullable: true, example: 117 })
  runtimeMinutes!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'https URL of the poster. Null when the movie has none or the server runs with ' +
      'POSTERS=generated; the SPA then draws a generated poster.',
    example: 'https://upload.wikimedia.org/wikipedia/en/9/9f/Blade_Runner_%281982_poster%29.png',
  })
  posterUrl!: string | null;

  @ApiProperty({ type: () => GenreRefDto, isArray: true })
  genres!: GenreRefDto[];

  @ApiProperty({ type: () => PersonRefDto, isArray: true, description: 'In credit order.' })
  directors!: PersonRefDto[];

  @ApiProperty({ description: 'Average score from 0 to 10; 0 when unrated.', example: 8.1 })
  ratingAvg!: number;

  @ApiProperty({ example: 12 })
  ratingCount!: number;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: "Whether the movie is on the caller's watchlist; null for anonymous callers.",
    example: false,
  })
  inWatchlist!: boolean | null;
}

/** A movie's detail page. */
export class MovieDetailDto extends MovieSummaryDto {
  @ApiProperty({ type: String, nullable: true, example: null })
  originalTitle!: string | null;

  @ApiProperty({ example: 'In 2019 Los Angeles, a blade runner hunts four replicants.' })
  overview!: string;

  @ApiProperty({ type: String, nullable: true, example: 'English' })
  language!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'United States' })
  country!: string | null;

  @ApiProperty({ type: () => PersonRefDto, isArray: true, description: 'In billing order.' })
  cast!: PersonRefDto[];

  @ApiProperty({
    enum: POSTER_LICENSES,
    enumName: 'PosterLicense',
    nullable: true,
    description: 'Licence of the poster on Wikimedia Commons; non-free posters are fair use.',
  })
  posterLicense!: PosterLicense | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'https://en.wikipedia.org/wiki/Blade_Runner',
  })
  wikipediaUrl!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'tt0083658' })
  imdbId!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: "The caller's own score (1-10); null when anonymous or not rated.",
    example: null,
  })
  myRating!: number | null;

  @ApiProperty({
    description:
      'Number of reviews the caller can see, the `total` of the movie review list: the visible ' +
      "ones, plus the caller's own hidden ones, or every hidden one for editors and admins.",
    example: 3,
  })
  reviewCount!: number;

  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  updatedAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Set when the movie is soft-deleted. Only admins can see deleted movies.',
    example: null,
  })
  deletedAt!: string | null;
}

/** A movie as referenced from elsewhere (moderation queue, audit log). */
export class MovieRefDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'Blade Runner' })
  title!: string;
}

export class MovieSummaryPage extends PageOf(MovieSummaryDto) {}
