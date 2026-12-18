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
import { MovieListQueryDto } from './dto/movie-filters.dto.js';
import { CreateMovieDto, UpdateMovieDto } from './dto/movie-input.dto.js';
import { MovieDetailDto, MovieSummaryPage } from './dto/movie.dto.js';
import { MoviesService } from './movies.service.js';

@ApiTags('movies')
@Controller('movies')
export class MoviesController {
  constructor(private readonly movies: MoviesService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: 'Browse, search and filter the catalog',
    description: 'Keyset-paginated. Deleted movies are never listed.',
  })
  @ApiOkResponse({ type: MovieSummaryPage })
  @ApiProblems(400)
  listMovies(
    @Query() query: MovieListQueryDto,
    @CurrentUser() user: AuthUser | null,
  ): MovieSummaryPage {
    return this.movies.list(query, user);
  }

  @Get(':id')
  @Public()
  @ApiOperation({
    summary: 'A movie with its cast, credits and the caller’s rating',
    description: 'A deleted movie is a 404, except for admins (who see `deletedAt`).',
  })
  @ApiOkResponse({ type: MovieDetailDto })
  @ApiProblems(400, 404)
  getMovie(
    @Param('id', ParseIdPipe) id: number,
    @CurrentUser() user: AuthUser | null,
  ): MovieDetailDto {
    return this.movies.detail(id, user);
  }

  @Post()
  @Roles('editor')
  @ApiOperation({ summary: 'Add a movie' })
  @ApiCreatedResponse({ type: MovieDetailDto })
  @ApiProblems(400)
  createMovie(
    @Body() body: CreateMovieDto,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): MovieDetailDto {
    return this.movies.create(body, user, requestId);
  }

  @Patch(':id')
  @Roles('editor')
  @ApiOperation({ summary: 'Edit a movie', description: 'Send only the fields that change.' })
  @ApiOkResponse({ type: MovieDetailDto })
  @ApiProblems(400, 404)
  updateMovie(
    @Param('id', ParseIdPipe) id: number,
    @Body() body: UpdateMovieDto,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): MovieDetailDto {
    return this.movies.update(id, body, user, requestId);
  }

  @Delete(':id')
  @Roles('editor')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a movie (soft delete; an admin can restore it)' })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiProblems(400, 404)
  deleteMovie(
    @Param('id', ParseIdPipe) id: number,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): void {
    this.movies.remove(id, user, requestId);
  }

  @Post(':id/restore')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restore a deleted movie' })
  @ApiOkResponse({ type: MovieDetailDto })
  @ApiProblems(400, 404)
  restoreMovie(
    @Param('id', ParseIdPipe) id: number,
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): MovieDetailDto {
    return this.movies.restore(id, user, requestId);
  }
}
