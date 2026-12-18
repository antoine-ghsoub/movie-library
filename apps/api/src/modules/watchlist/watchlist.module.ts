import { Module } from '@nestjs/common';
import { MoviesModule } from '../movies/movies.module.js';
import { WatchlistController } from './watchlist.controller.js';
import { WatchlistRepository } from './watchlist.repository.js';
import { WatchlistService } from './watchlist.service.js';

@Module({
  imports: [MoviesModule],
  controllers: [WatchlistController],
  providers: [WatchlistRepository, WatchlistService],
})
export class WatchlistModule {}
