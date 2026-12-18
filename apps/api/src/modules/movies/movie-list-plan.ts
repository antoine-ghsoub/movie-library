import { HttpStatus } from '@nestjs/common';
import type { GenreSlug } from '../../common/domain.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { toFtsQuery } from '../../common/search/fts-query.js';
import type { MovieListQueryDto, MovieSort } from './dto/movie-filters.dto.js';
import { decodeKeysetCursor, type KeysetCursor } from './keyset-cursor.js';

/** The filters of `GET /movies` after normalisation. Absent means "no filter". */
export interface MovieListFilters {
  /** FTS5 MATCH expression from toFtsQuery; null when there is no searchable text. */
  match: string | null;
  /** Distinct genre slugs; a movie must have all of them. */
  genres: GenreSlug[];
  yearFrom?: number;
  yearTo?: number;
  runtimeMin?: number;
  runtimeMax?: number;
  minRating?: number;
  language?: string;
  personId?: number;
}

/** Everything the repository needs to fetch one page of `GET /movies`. */
export interface MovieListPlan {
  filters: MovieListFilters;
  sort: MovieSort;
  /** Keyset position of the last row of the previous page; null for the first page. */
  after: KeysetCursor | null;
  limit: number;
}

/**
 * Turns the validated query into a plan:
 * - `q` goes through the FTS sanitiser; text with nothing searchable in it ("***") is treated
 *   exactly like an absent `q`;
 * - the default sort is `relevance` with a search text and `popular` without one, and an
 *   explicit `relevance` without a search text is a 400 on `sort`;
 * - the cursor must have been issued for the same sort, with a value of the sort column's type
 *   (the title for `title`, a number for every other sort).
 */
export function planMovieList(query: MovieListQueryDto): MovieListPlan {
  const match = query.q === undefined ? null : toFtsQuery(query.q);
  const sort = query.sort ?? (match === null ? 'popular' : 'relevance');

  if (sort === 'relevance' && match === null) {
    throw new ProblemException({
      status: HttpStatus.BAD_REQUEST,
      detail: 'The request is invalid.',
      errors: [{ path: 'sort', message: 'sort "relevance" needs a search text in q' }],
    });
  }

  return {
    filters: {
      match,
      genres: [...new Set(query.genre ?? [])],
      yearFrom: query.yearFrom,
      yearTo: query.yearTo,
      runtimeMin: query.runtimeMin,
      runtimeMax: query.runtimeMax,
      // Every movie is rated at least 0 (unrated ones count as 0), so 0 is no constraint at all.
      minRating: query.minRating === 0 ? undefined : query.minRating,
      language: query.language,
      personId: query.person,
    },
    sort,
    after:
      query.cursor === undefined
        ? null
        : decodeKeysetCursor(query.cursor, sort, sort === 'title' ? 'string' : 'number'),
    limit: query.limit,
  };
}
