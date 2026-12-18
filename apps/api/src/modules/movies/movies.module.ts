import { Module } from '@nestjs/common';
import { MovieReadService } from './movie-read.service.js';
import { MoviesController } from './movies.controller.js';
import { MoviesRepository } from './movies.repository.js';
import { MoviesService } from './movies.service.js';

@Module({
  controllers: [MoviesController],
  providers: [MoviesRepository, MoviesService, MovieReadService],
  // Movie cards and existence checks for other features (watchlist, people, ...).
  exports: [MovieReadService],
})
export class MoviesModule {}
