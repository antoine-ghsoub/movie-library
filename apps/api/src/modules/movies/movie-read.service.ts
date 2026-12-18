import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import type { MovieDetailDto, MovieSummaryDto } from './dto/movie.dto.js';
import {
  MoviesRepository,
  type GenreRef,
  type MovieCardRow,
  type MovieRecord,
  type PersonRef,
} from './movies.repository.js';
import { roundRatingAvg } from '../ratings/rating-aggregate.js';
import { hiddenReviewAccess } from '../reviews/reviews.policy.js';

/** What a card needs besides the movie row, loaded for a whole page at once. */
interface CardData {
  genres: Map<number, GenreRef[]>;
  directors: Map<number, PersonRef[]>;
  /** Null for an anonymous viewer. */
  watchlisted: Set<number> | null;
}

/**
 * Builds the movie DTOs. Exported by MoviesModule, so that every list of movies in the API
 * (catalog, watchlist, a person's films) has the same cards, loaded the same way: one query per
 * kind of data for the whole page, never one per movie.
 */
@Injectable()
export class MovieReadService {
  constructor(
    private readonly repository: MoviesRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** True when the movie exists and is not deleted. */
  existsActive(id: number): boolean {
    return this.repository.isActive(id);
  }

  /** Cards for the given movie ids, in that order. Deleted or unknown ids are left out. */
  summariesByIds(ids: readonly number[], viewer: AuthUser | null): MovieSummaryDto[] {
    const cards = new Map(this.repository.cardsByIds(ids).map((card) => [card.id, card]));
    const ordered = ids.flatMap((id) => cards.get(id) ?? []);
    return this.summaries(ordered, viewer);
  }

  /** Cards for rows already loaded, in their order. */
  summaries(rows: readonly MovieCardRow[], viewer: AuthUser | null): MovieSummaryDto[] {
    const data = this.loadCardData(
      rows.map((row) => row.id),
      viewer,
    );
    return rows.map((row) => this.toSummary(row, data));
  }

  /** The detail page of a movie. Whether the viewer may see it is the caller's decision. */
  detail(movie: MovieRecord, viewer: AuthUser | null): MovieDetailDto {
    const generatedPosters = this.config.posters === 'generated';
    return {
      ...this.toSummary(movie, this.loadCardData([movie.id], viewer)),
      originalTitle: movie.originalTitle,
      overview: movie.overview,
      language: movie.language,
      country: movie.country,
      cast: this.repository.creditsByMovie([movie.id], 'cast').get(movie.id) ?? [],
      // No poster is served in generated mode, so neither is its licence.
      posterLicense: generatedPosters ? null : movie.posterLicense,
      wikipediaUrl: movie.wikipediaUrl,
      imdbId: movie.imdbId,
      myRating: viewer ? this.repository.scoreOf(viewer.id, movie.id) : null,
      // The same rule as the review list, so this equals that list's `total` for every caller.
      reviewCount: this.repository.reviewCount(movie.id, hiddenReviewAccess(viewer)),
      createdAt: movie.createdAt.toISOString(),
      updatedAt: movie.updatedAt.toISOString(),
      deletedAt: movie.deletedAt?.toISOString() ?? null,
    };
  }

  /** Three batched queries whatever the number of movies (two for an anonymous viewer). */
  private loadCardData(ids: readonly number[], viewer: AuthUser | null): CardData {
    return {
      genres: this.repository.genresByMovie(ids),
      directors: this.repository.creditsByMovie(ids, 'director'),
      watchlisted: viewer ? this.repository.watchlistedIds(viewer.id, ids) : null,
    };
  }

  private toSummary(row: MovieCardRow, data: CardData): MovieSummaryDto {
    return {
      id: row.id,
      title: row.title,
      year: row.year,
      runtimeMinutes: row.runtimeMinutes,
      // POSTERS=generated: the SPA draws posters itself and never loads a remote image.
      posterUrl: this.config.posters === 'generated' ? null : row.posterUrl,
      genres: data.genres.get(row.id) ?? [],
      directors: data.directors.get(row.id) ?? [],
      // The stored mean keeps full precision for sorting; responses (and minRating) use one decimal.
      ratingAvg: roundRatingAvg(row.ratingAvg),
      ratingCount: row.ratingCount,
      inWatchlist: data.watchlisted ? data.watchlisted.has(row.id) : null,
    };
  }
}
