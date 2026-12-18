/**
 * The SQL of `GET /movies`, built from a MovieListPlan. Part of the repository layer: only
 * MoviesRepository runs it. It is plain SQL text with `?` parameters (never user text in the
 * string), so the statement unit-tested here and checked with EXPLAIN QUERY PLAN is exactly the
 * statement that runs.
 *
 * Page query:
 *
 *   WITH matches AS MATERIALIZED (            -- only with a search text
 *     SELECT rowid AS movie_id, bm25(...) AS score FROM movies_fts WHERE movies_fts MATCH ?
 *   )
 *   SELECT <card columns>, <sort column> AS sortValue
 *   FROM movies m [JOIN matches ON matches.movie_id = m.id]
 *   WHERE m.deleted_at IS NULL AND <filters> [AND (<sort column>, m.id) > (?, ?)]
 *   ORDER BY <sort column> ASC, m.id ASC      -- or both DESC
 *   LIMIT ?                                   -- limit + 1: the extra row proves a next page
 *
 * Keyset pagination: the cursor is the (sort value, id) of the last row of the previous page,
 * and the next page is "the rows after it in this order", written as one row-value comparison
 * (relevance anchors on the cursor's row instead: see keysetCondition). The id breaks ties in
 * the same direction as the sort column, so for every sort except relevance the (column, id)
 * index on movies returns rows already in order: SQLite reads the first limit + 1 matching
 * index entries and stops, with no sort step.
 *
 * The count query has the same FROM and WHERE, without the keyset condition.
 */
import type { MovieSort } from './dto/movie-filters.dto.js';
import type { KeysetCursor } from './keyset-cursor.js';
import type { MovieListFilters, MovieListPlan } from './movie-list-plan.js';

export type SqlValue = string | number;

export interface SqlQuery {
  sql: string;
  params: SqlValue[];
}

interface SortColumn {
  /** The column, as written in SELECT and in the keyset comparison. */
  column: string;
  /** Collation of the matching index, applied to ORDER BY and to the cursor value. */
  collation: '' | ' COLLATE NOCASE';
  descending: boolean;
}

/** Each sort and the index it reads: see the indexes on `movies` in db/schema.ts. */
const SORT_COLUMNS: Record<MovieSort, SortColumn> = {
  popular: { column: 'm.popularity', collation: '', descending: true }, // movies_popularity_idx
  // bm25 scores are negative, and lower is better. Computed per query, so no index.
  relevance: { column: 'matches.score', collation: '', descending: false },
  // NOCASE folds ASCII letters only, which is what the movies_title_idx index stores.
  title: { column: 'm.title', collation: ' COLLATE NOCASE', descending: false },
  year: { column: 'm.year', collation: '', descending: false }, // movies_year_idx
  '-year': { column: 'm.year', collation: '', descending: true }, // movies_year_idx, backwards
  '-rating': { column: 'm.rating_avg', collation: '', descending: true }, // movies_rating_idx
  '-created': { column: 'm.created_at', collation: '', descending: true }, // movies_created_idx
};

/**
 * bm25 weights, one per movies_fts column (title, original_title, overview, people_text). A hit
 * in the title counts ten times a hit in the overview, so "alien" ranks the movie called Alien
 * above a movie whose overview mentions an alien; names rank between the two.
 */
const BM25_WEIGHTS = '10.0, 5.0, 1.0, 3.0';

/** Card columns, aliased to the property names of MovieListRow. */
const CARD_COLUMNS = [
  'm.id',
  'm.title',
  'm.year',
  'm.runtime_minutes AS runtimeMinutes',
  'm.poster_url AS posterUrl',
  'm.rating_avg AS ratingAvg',
  'm.rating_count AS ratingCount',
].join(', ');

/**
 * The rating every response shows, roundRatingAvg(rating_avg) = Math.round(avg * 10) / 10, in
 * SQL: for a positive x, CAST(x + 0.5 AS INTEGER) is Math.round(x), and both sides compute in
 * IEEE doubles. `minRating` compares this, so a film shown as 7 is kept by minRating=7 (its mean
 * may be 6.96); sorting keeps the full-precision column. SQLite's round() is not used: it rounds
 * the exact binary value of the mean, so 179 / 20 = 8.95 becomes 8.9 where responses show 9.
 */
const DISPLAYED_RATING = 'CAST(m.rating_avg * 10 + 0.5 AS INTEGER) / 10.0';

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

/**
 * The CTE and join for a search text: the ids of the matching movies with their bm25 score.
 * MATERIALIZED makes SQLite compute each score once and store it, instead of re-evaluating
 * bm25() wherever `matches.score` appears (keyset condition, ORDER BY, SELECT).
 */
function searchSource(filters: MovieListFilters): SqlQuery & { join: string } {
  if (filters.match === null) {
    return { sql: '', join: '', params: [] };
  }
  return {
    sql:
      'WITH matches AS MATERIALIZED (' +
      `SELECT rowid AS movie_id, bm25(movies_fts, ${BM25_WEIGHTS}) AS score ` +
      'FROM movies_fts WHERE movies_fts MATCH ?) ',
    join: ' JOIN matches ON matches.movie_id = m.id',
    params: [filters.match],
  };
}

/** One condition per filter, ANDed. Soft-deleted movies are always excluded. */
export function buildFilterConditions(filters: MovieListFilters): SqlQuery {
  const conditions = ['m.deleted_at IS NULL'];
  const params: SqlValue[] = [];
  const add = (condition: string, ...values: SqlValue[]) => {
    conditions.push(condition);
    params.push(...values);
  };

  if (filters.genres.length > 0) {
    // "Has all of these genres": keep the movies with one movie_genres row per requested genre.
    // Counting works because (movie_id, genre_id) is the primary key and the slugs are distinct.
    add(
      'm.id IN (SELECT mg.movie_id FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id ' +
        `WHERE g.slug IN (${placeholders(filters.genres.length)}) ` +
        'GROUP BY mg.movie_id HAVING COUNT(*) = ?)',
      ...filters.genres,
      filters.genres.length,
    );
  }
  if (filters.yearFrom !== undefined) {
    add('m.year >= ?', filters.yearFrom);
  }
  if (filters.yearTo !== undefined) {
    add('m.year <= ?', filters.yearTo);
  }
  // A NULL runtime (unknown) fails both comparisons: a runtime filter excludes those movies.
  if (filters.runtimeMin !== undefined) {
    add('m.runtime_minutes >= ?', filters.runtimeMin);
  }
  if (filters.runtimeMax !== undefined) {
    add('m.runtime_minutes <= ?', filters.runtimeMax);
  }
  if (filters.minRating !== undefined) {
    // Unrated movies store rating_avg = 0; a rating filter means "rated, and at least this".
    add(`m.rating_count > 0 AND ${DISPLAYED_RATING} >= ?`, filters.minRating);
  }
  if (filters.language !== undefined) {
    add('m.language = ? COLLATE NOCASE', filters.language);
  }
  if (filters.personId !== undefined) {
    add(
      'm.id IN (SELECT mc.movie_id FROM movie_credits mc WHERE mc.person_id = ?)',
      filters.personId,
    );
  }

  return { sql: conditions.join(' AND '), params };
}

/** The page query: `limit + 1` rows after the cursor, in the plan's order. */
export function buildPageQuery(plan: MovieListPlan): SqlQuery {
  const { column, collation, descending } = SORT_COLUMNS[plan.sort];
  const search = searchSource(plan.filters);
  const filters = buildFilterConditions(plan.filters);
  const keyset = plan.after ? keysetCondition(plan.sort, plan.after) : null;
  const direction = descending ? 'DESC' : 'ASC';

  return {
    sql:
      `${search.sql}SELECT ${CARD_COLUMNS}, ${column} AS sortValue ` +
      `FROM movies m${search.join} WHERE ${filters.sql}${keyset ? ` AND ${keyset.sql}` : ''} ` +
      `ORDER BY ${column}${collation} ${direction}, m.id ${direction} LIMIT ?`,
    params: [...search.params, ...filters.params, ...(keyset?.params ?? []), plan.limit + 1],
  };
}

/**
 * "After the cursor": one row-value comparison, `<` for a descending sort, `>` for ascending.
 *
 * Relevance is different. bm25 depends on statistics of the whole index (row count, average
 * lengths), so adding or editing any movie shifts every score, and the score stored in the
 * cursor may no longer fall between the same two rows: the walk would skip or repeat movies.
 * So the cursor's row is looked up in this query's matches and the page starts after its
 * current score. All scores move together, so the boundary stays where it was; the stored
 * score is only a fallback for a row that no longer matches.
 */
function keysetCondition(sort: MovieSort, after: KeysetCursor): SqlQuery {
  if (sort === 'relevance') {
    return {
      sql:
        '(matches.score, m.id) > ' +
        '(COALESCE((SELECT score FROM matches WHERE movie_id = ?), ?), ?)',
      params: [after.id, after.value, after.id],
    };
  }
  const { column, collation, descending } = SORT_COLUMNS[sort];
  return {
    sql: `(${column}, m.id) ${descending ? '<' : '>'} (?${collation}, ?)`,
    params: [after.value, after.id],
  };
}

/** Number of movies matching the filters (all pages). */
export function buildCountQuery(filters: MovieListFilters): SqlQuery {
  const search = searchSource(filters);
  const conditions = buildFilterConditions(filters);
  return {
    sql:
      `${search.sql}SELECT COUNT(*) AS total ` +
      `FROM movies m${search.join} WHERE ${conditions.sql}`,
    params: [...search.params, ...conditions.params],
  };
}
