import { Body, Controller, Delete, Param, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { ParseIdPipe } from '../../common/http/parse-id.pipe.js';
import { RatingAggregateDto, RatingInputDto, RatingResultDto } from './dto/rating.dto.js';
import { RatingsService } from './ratings.service.js';

@ApiTags('ratings')
@Controller('movies/:id/rating')
export class RatingsController {
  constructor(private readonly ratings: RatingsService) {}

  @Put()
  @Roles('member')
  @ApiOperation({ summary: 'Rate a movie, or change my rating (idempotent)' })
  @ApiOkResponse({ type: RatingResultDto })
  @ApiProblems(400, 404)
  rateMovie(
    @Param('id', ParseIdPipe) movieId: number,
    @Body() body: RatingInputDto,
    @CurrentUser() user: AuthUser,
  ): RatingResultDto {
    return this.ratings.rate(user.id, movieId, body.score);
  }

  @Delete()
  @Roles('member')
  @ApiOperation({ summary: 'Remove my rating (idempotent)' })
  @ApiOkResponse({ type: RatingAggregateDto })
  @ApiProblems(400, 404)
  deleteRating(
    @Param('id', ParseIdPipe) movieId: number,
    @CurrentUser() user: AuthUser,
  ): RatingAggregateDto {
    return this.ratings.removeRating(user.id, movieId);
  }
}
