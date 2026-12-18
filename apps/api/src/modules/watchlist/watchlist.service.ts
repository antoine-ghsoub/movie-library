import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { buildPage, type PageQueryDto } from '../../common/pagination/page.js';
import type { MovieSummaryPage } from '../movies/dto/movie.dto.js';
import { decodeKeysetCursor } from '../movies/keyset-cursor.js';
import { MovieReadService } from '../movies/movie-read.service.js';
import { WatchlistRepository } from './watchlist.repository.js';

/** Sort key stamped into watchlist cursors, so a catalog cursor cannot be replayed here. */
export const WATCHLIST_SORT = '-added';

@Injectable()
export class WatchlistService {
  constructor(
    private readonly repository: WatchlistRepository,
    private readonly movies: MovieReadService,
  ) {}

  list(query: PageQueryDto, user: AuthUser): MovieSummaryPage {
    const after =
      query.cursor === undefined
        ? null
        : decodeKeysetCursor(query.cursor, WATCHLIST_SORT, 'number');
    const page = buildPage(this.repository.page(user.id, after, query.limit), {
      limit: query.limit,
      total: this.repository.count(user.id),
      sort: WATCHLIST_SORT,
      keyOf: (entry) => ({ value: entry.addedAt, id: entry.movieId }),
    });
    const items = this.movies.summariesByIds(
      page.items.map((entry) => entry.movieId),
      user,
    );
    return { ...page, items };
  }

  /** Idempotent. Only a movie that exists and is not deleted can be added. */
  add(user: AuthUser, movieId: number, now = new Date()): void {
    if (!this.movies.existsActive(movieId)) {
      throw new NotFoundException('Movie not found');
    }
    this.repository.add(user.id, movieId, now);
  }

  /** Idempotent: removing a movie that is not on the list (or does not exist) is fine. */
  remove(user: AuthUser, movieId: number): void {
    this.repository.remove(user.id, movieId);
  }
}
