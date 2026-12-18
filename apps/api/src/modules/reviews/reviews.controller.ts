import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { ParseIdPipe } from '../../common/http/parse-id.pipe.js';
import { RequestId } from '../../common/http/request-id.js';
import { PageQueryDto } from '../../common/pagination/page.js';
import {
  ModerationQueryDto,
  ModerationReviewPage,
  ReviewDto,
  ReviewInputDto,
  ReviewModerationDto,
  ReviewPage,
} from './dto/review.dto.js';
import { ReviewsService } from './reviews.service.js';

/** Reviews of a movie, the author's own edits, and the editors' moderation queue. */
@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('movies/:id/reviews')
  @Public()
  @ApiOperation({
    summary: 'Reviews of a movie, newest first',
    description: 'Visible reviews, plus the caller’s own hidden review; editors see all.',
  })
  @ApiOkResponse({ type: ReviewPage })
  @ApiProblems(400, 404)
  listMovieReviews(
    @Param('id', ParseIdPipe) movieId: number,
    @Query() query: PageQueryDto,
    @CurrentUser() user: AuthUser | null,
  ): ReviewPage {
    return this.reviews.listForMovie(movieId, query, user);
  }

  @Post('movies/:id/reviews')
  @Roles('member')
  @ApiOperation({ summary: 'Review a movie', description: 'One review per user per movie (409).' })
  @ApiCreatedResponse({ type: ReviewDto })
  @ApiProblems(400, 404, 409)
  createReview(
    @Param('id', ParseIdPipe) movieId: number,
    @Body() body: ReviewInputDto,
    @CurrentUser() user: AuthUser,
  ): ReviewDto {
    return this.reviews.create(movieId, body.body, user);
  }

  @Patch('reviews/:id')
  @Roles('member')
  @ApiOperation({ summary: 'Edit my review', description: 'Only the author (403 otherwise).' })
  @ApiOkResponse({ type: ReviewDto })
  @ApiProblems(400, 404)
  updateReview(
    @Param('id', ParseIdPipe) id: number,
    @Body() body: ReviewInputDto,
    @CurrentUser() user: AuthUser,
  ): ReviewDto {
    return this.reviews.update(id, body.body, user);
  }

  @Delete('reviews/:id')
  @Roles('member')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a review',
    description: 'The author, or an editor or admin (audited).',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiProblems(400, 404)
  deleteReview(
    @Param('id', ParseIdPipe) id: number,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): void {
    this.reviews.delete(id, user, requestId);
  }

  @Patch('reviews/:id/moderation')
  @Roles('editor')
  @ApiOperation({ summary: 'Hide or show a review (audited)' })
  @ApiOkResponse({ type: ReviewDto })
  @ApiProblems(400, 404)
  moderateReview(
    @Param('id', ParseIdPipe) id: number,
    @Body() body: ReviewModerationDto,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): ReviewDto {
    return this.reviews.moderate(id, body.status, user, requestId);
  }

  @Get('moderation/reviews')
  @Roles('editor')
  @ApiOperation({ summary: 'Moderation queue: all reviews, newest first' })
  @ApiOkResponse({ type: ModerationReviewPage })
  @ApiProblems(400)
  listModerationQueue(
    @Query() query: ModerationQueryDto,
    @CurrentUser() user: AuthUser,
  ): ModerationReviewPage {
    return this.reviews.moderationQueue(query, user);
  }
}
