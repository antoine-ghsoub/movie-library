import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class RatingInputDto {
  @ApiProperty({ minimum: 1, maximum: 10, example: 8 })
  @IsInt()
  @Min(1)
  @Max(10)
  score!: number;
}

/** The movie's rating aggregates after the change. */
export class RatingAggregateDto {
  @ApiProperty({ description: 'Average score from 0 to 10; 0 when unrated.', example: 7.9 })
  ratingAvg!: number;

  @ApiProperty({ example: 13 })
  ratingCount!: number;
}

export class RatingResultDto extends RatingAggregateDto {
  @ApiProperty({ description: "The caller's score.", minimum: 1, maximum: 10, example: 8 })
  score!: number;
}
