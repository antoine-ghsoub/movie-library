import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { REVIEW_STATUSES, type ReviewStatus } from '../../../common/domain.js';
import { PageOf, PageQueryDto } from '../../../common/pagination/page.js';
import { CodePointLength } from '../../../common/validation/decorators.js';
import { MovieRefDto } from '../../movies/dto/movie.dto.js';
import { normaliseReviewBody } from '../review-body.js';

export const MAX_REVIEW_LENGTH = 4000;

export class ReviewAuthorDto {
  @ApiProperty({ example: 7 })
  id!: number;

  @ApiProperty({ example: 'Demo Member' })
  displayName!: string;
}

export class ReviewDto {
  @ApiProperty({ example: 101 })
  id!: number;

  @ApiProperty({ example: 'Still the best-looking film ever made.' })
  body!: string;

  @ApiProperty({
    enum: REVIEW_STATUSES,
    enumName: 'ReviewStatus',
    description: 'Hidden reviews are shown only to their author and to editors.',
    example: 'visible',
  })
  status!: ReviewStatus;

  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  updatedAt!: string;

  @ApiProperty({ type: () => ReviewAuthorDto })
  author!: ReviewAuthorDto;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: "The author's own rating of the movie, or null.",
    example: 9,
  })
  authorScore!: number | null;

  @ApiProperty({ description: 'True when the caller wrote this review.', example: false })
  isMine!: boolean;
}

export class ReviewPage extends PageOf(ReviewDto) {}

/** Body of `POST /movies/:id/reviews` and `PATCH /reviews/:id`. */
export class ReviewInputDto {
  @ApiProperty({ minLength: 1, maxLength: MAX_REVIEW_LENGTH, description: 'Plain text.' })
  // Normalised before validation, so the length rule applies to exactly the text that is stored.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normaliseReviewBody(value) : value,
  )
  @IsString()
  @CodePointLength(1, MAX_REVIEW_LENGTH)
  body!: string;
}

export class ReviewModerationDto {
  @ApiProperty({ enum: REVIEW_STATUSES, enumName: 'ReviewStatus', example: 'hidden' })
  @IsIn(REVIEW_STATUSES)
  status!: ReviewStatus;
}

/** A review in the moderation queue, with the movie it belongs to. */
export class ModerationReviewDto extends ReviewDto {
  @ApiProperty({ type: () => MovieRefDto })
  movie!: MovieRefDto;
}

export class ModerationReviewPage extends PageOf(ModerationReviewDto) {}

export class ModerationQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    enum: REVIEW_STATUSES,
    enumName: 'ReviewStatus',
    description: 'Only reviews with this status. Omit for all. Newest first.',
  })
  @IsOptional()
  @IsIn(REVIEW_STATUSES)
  status?: ReviewStatus;
}
