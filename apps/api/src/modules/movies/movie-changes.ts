// Pure rules for saving a movie: what a create stores, what a PATCH changes, and the audit diff.
import { diffFields } from '../../common/audit/diff-fields.js';
import type { GenreSlug } from '../../common/domain.js';
import type { CreateMovieDto, UpdateMovieDto } from './dto/movie-input.dto.js';
import type { EditableMovieColumns, PersonRef } from './movies.repository.js';

export type MovieDiff = ReturnType<typeof diffFields>;

/** The movie columns an editor sets directly (the lists are separate). */
export const EDITABLE_COLUMNS = [
  'title',
  'originalTitle',
  'year',
  'runtimeMinutes',
  'overview',
  'posterUrl',
  'language',
  'country',
] as const satisfies ReadonlyArray<keyof EditableMovieColumns>;

/**
 * Everything an editor can change, as compared for a PATCH and recorded in the audit log.
 * Genres are sorted by slug (a movie's genres have no order); credits keep their order, and carry
 * the person id next to the name so that swapping a person for a namesake is still a change.
 */
export interface MovieSnapshot extends EditableMovieColumns {
  genres: GenreSlug[];
  directors: PersonRef[];
  cast: PersonRef[];
}

/** Snapshot of a stored movie (`movie` may carry more columns; only the editable ones are kept). */
export function snapshotOf(
  movie: EditableMovieColumns,
  genres: readonly GenreSlug[],
  directors: readonly PersonRef[],
  cast: readonly PersonRef[],
): MovieSnapshot {
  return {
    title: movie.title,
    originalTitle: movie.originalTitle,
    year: movie.year,
    runtimeMinutes: movie.runtimeMinutes,
    overview: movie.overview,
    posterUrl: movie.posterUrl,
    language: movie.language,
    country: movie.country,
    genres: [...genres].sort(),
    directors: [...directors],
    cast: [...cast],
  };
}

/** Columns of a new movie: optional fields that were left out are stored as null. */
export function newMovieColumns(input: CreateMovieDto): EditableMovieColumns {
  return {
    title: input.title,
    originalTitle: input.originalTitle ?? null,
    year: input.year,
    runtimeMinutes: input.runtimeMinutes ?? null,
    overview: input.overview,
    posterUrl: input.posterUrl ?? null,
    language: input.language ?? null,
    country: input.country ?? null,
  };
}

/** `value` when the request sent the field (null included), else the current value. */
function sentOr<T>(value: T | undefined, current: T): T {
  return value === undefined ? current : value;
}

/**
 * The movie after a PATCH. Only the fields present in the body change; null clears an optional
 * field; a list that is present replaces the whole list. `credits` holds the resolved people for
 * the credit lists the body contains.
 */
export function applyUpdate(
  before: MovieSnapshot,
  input: UpdateMovieDto,
  credits: { directors?: PersonRef[]; cast?: PersonRef[] },
): MovieSnapshot {
  return {
    title: sentOr(input.title, before.title),
    originalTitle: sentOr(input.originalTitle, before.originalTitle),
    year: sentOr(input.year, before.year),
    runtimeMinutes: sentOr(input.runtimeMinutes, before.runtimeMinutes),
    overview: sentOr(input.overview, before.overview),
    posterUrl: sentOr(input.posterUrl, before.posterUrl),
    language: sentOr(input.language, before.language),
    country: sentOr(input.country, before.country),
    genres: input.genreSlugs === undefined ? before.genres : [...input.genreSlugs].sort(),
    directors: credits.directors ?? before.directors,
    cast: credits.cast ?? before.cast,
  };
}

/** The columns named in `diff`, with their new values: the SET list of the UPDATE. */
export function changedColumns(
  diff: MovieDiff,
  after: MovieSnapshot,
): Partial<EditableMovieColumns> {
  const changes: Partial<EditableMovieColumns> = {};
  for (const column of EDITABLE_COLUMNS) {
    if (column in diff) {
      Object.assign(changes, { [column]: after[column] });
    }
  }
  return changes;
}

/** Audit diff of a new movie: every field that has a value, from null (lists from empty). */
export function creationDiff(created: MovieSnapshot): MovieDiff {
  const blank = {
    title: null,
    originalTitle: null,
    year: null,
    runtimeMinutes: null,
    overview: null,
    posterUrl: null,
    language: null,
    country: null,
    genres: [],
    directors: [],
    cast: [],
  };
  return diffFields<Record<string, unknown>>(blank, { ...created });
}
