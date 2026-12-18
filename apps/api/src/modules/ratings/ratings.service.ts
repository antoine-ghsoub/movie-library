import { Injectable, NotFoundException } from '@nestjs/common';
import type { AppTransaction } from '../../db/connection.js';
import { DatabaseService } from '../../db/database.service.js';
import type { RatingAggregateDto, RatingResultDto } from './dto/rating.dto.js';
import { roundRatingAvg, type RatingAggregate } from './rating-aggregate.js';
import { RatingsRepository } from './ratings.repository.js';

function toAggregateDto(aggregate: RatingAggregate): RatingAggregateDto {
  return { ratingAvg: roundRatingAvg(aggregate.ratingAvg), ratingCount: aggregate.ratingCount };
}

/**
 * A member's 1-10 score of a movie. Each change and the movie's aggregates are written in one
 * transaction, so `movies.rating_avg` and `rating_count` always match the ratings table.
 */
@Injectable()
export class RatingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ratings: RatingsRepository,
  ) {}

  rate(userId: number, movieId: number, score: number): RatingResultDto {
    const aggregate = this.database.transaction((tx) => {
      this.assertMovieIsActive(tx, movieId);
      this.ratings.upsert(tx, { userId, movieId, score });
      return this.ratings.refreshAggregates(tx, movieId);
    });
    return { score, ...toAggregateDto(aggregate) };
  }

  /** Idempotent: removing a rating that does not exist still answers with the aggregates. */
  removeRating(userId: number, movieId: number): RatingAggregateDto {
    const aggregate = this.database.transaction((tx) => {
      this.assertMovieIsActive(tx, movieId);
      this.ratings.delete(tx, userId, movieId);
      return this.ratings.refreshAggregates(tx, movieId);
    });
    return toAggregateDto(aggregate);
  }

  private assertMovieIsActive(tx: AppTransaction, movieId: number): void {
    if (!this.ratings.movieIsActive(tx, movieId)) {
      throw new NotFoundException('Movie not found.');
    }
  }
}
