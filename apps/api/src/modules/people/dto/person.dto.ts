import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Trim } from '../../../common/validation/decorators.js';
import { MovieSummaryDto } from '../../movies/dto/movie.dto.js';
import { PersonRefDto } from './person-ref.dto.js';

export class PersonQueryDto {
  @ApiPropertyOptional({
    description: 'Name prefix, case-insensitive. Omit to list people by name.',
    maxLength: 100,
    example: 'vill',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 20, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit: number = 10;
}

/** People picker results (not paginated: it is a type-ahead with a small limit). */
export class PersonListDto {
  @ApiProperty({ type: () => PersonRefDto, isArray: true })
  items!: PersonRefDto[];
}

export class PersonDetailDto extends PersonRefDto {
  @ApiProperty({
    type: () => MovieSummaryDto,
    isArray: true,
    description: 'Movies this person directed, newest first.',
  })
  directed!: MovieSummaryDto[];

  @ApiProperty({
    type: () => MovieSummaryDto,
    isArray: true,
    description: 'Movies this person acted in, newest first.',
  })
  actedIn!: MovieSummaryDto[];
}
