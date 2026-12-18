import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { ParseIdPipe } from '../../common/http/parse-id.pipe.js';
import { PageQueryDto } from '../../common/pagination/page.js';
import { MovieSummaryPage } from '../movies/dto/movie.dto.js';
import { WatchlistService } from './watchlist.service.js';

@ApiTags('watchlist')
@Controller('me/watchlist')
export class WatchlistController {
  constructor(private readonly watchlist: WatchlistService) {}

  @Get()
  @Roles('member')
  @ApiOperation({ summary: 'My watchlist, most recently added first' })
  @ApiOkResponse({ type: MovieSummaryPage })
  @ApiProblems(400)
  listWatchlist(@Query() query: PageQueryDto, @CurrentUser() user: AuthUser): MovieSummaryPage {
    return this.watchlist.list(query, user);
  }

  @Put(':movieId')
  @Roles('member')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Add a movie to my watchlist (idempotent)' })
  @ApiNoContentResponse({ description: 'On the watchlist.' })
  @ApiProblems(400, 404)
  addToWatchlist(
    @Param('movieId', ParseIdPipe) movieId: number,
    @CurrentUser() user: AuthUser,
  ): void {
    this.watchlist.add(user, movieId);
  }

  @Delete(':movieId')
  @Roles('member')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a movie from my watchlist (idempotent)' })
  @ApiNoContentResponse({ description: 'Not on the watchlist.' })
  @ApiProblems(400)
  removeFromWatchlist(
    @Param('movieId', ParseIdPipe) movieId: number,
    @CurrentUser() user: AuthUser,
  ): void {
    this.watchlist.remove(user, movieId);
  }
}
