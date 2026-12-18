import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service.js';
import { diffFields } from '../../common/audit/diff-fields.js';
import { hasRole, type AuthUser } from '../../common/auth/auth-user.js';
import { ProblemException, type FieldError } from '../../common/http/problem.exception.js';
import { buildPage } from '../../common/pagination/page.js';
import type { AppTransaction } from '../../db/connection.js';
import { DatabaseService } from '../../db/database.service.js';
import type { MovieListQueryDto } from './dto/movie-filters.dto.js';
import type { CreateMovieDto, CreditInputDto, UpdateMovieDto } from './dto/movie-input.dto.js';
import type { MovieDetailDto, MovieSummaryPage } from './dto/movie.dto.js';
import {
  applyUpdate,
  changedColumns,
  creationDiff,
  newMovieColumns,
  snapshotOf,
  type MovieSnapshot,
} from './movie-changes.js';
import { planMovieList } from './movie-list-plan.js';
import { MovieReadService } from './movie-read.service.js';
import { MoviesRepository, type MovieRecord, type PersonRef } from './movies.repository.js';

type CreditField = 'directors' | 'cast';

function movieNotFound(): NotFoundException {
  return new NotFoundException('Movie not found');
}

/** Rules of the catalog: listing, visibility of deleted movies, and every change an editor makes. */
@Injectable()
export class MoviesService {
  constructor(
    private readonly repository: MoviesRepository,
    private readonly reads: MovieReadService,
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /**
   * One page of the catalog. The page and the count are two statements on the one synchronous
   * SQLite connection, so no write can land between them and `total` matches the page.
   */
  list(query: MovieListQueryDto, viewer: AuthUser | null): MovieSummaryPage {
    const plan = planMovieList(query);
    const page = buildPage(this.repository.listPage(plan), {
      limit: plan.limit,
      total: this.repository.countMatching(plan.filters),
      sort: plan.sort,
      keyOf: (row) => ({ value: row.sortValue, id: row.id }),
    });
    return { ...page, items: this.reads.summaries(page.items, viewer) };
  }

  /** A deleted movie is a 404, except for admins, who see it with `deletedAt` set. */
  detail(id: number, viewer: AuthUser | null): MovieDetailDto {
    const movie = this.repository.findById(id);
    const isAdmin = viewer !== null && hasRole(viewer.role, 'admin');
    if (!movie || (movie.deletedAt !== null && !isAdmin)) {
      throw movieNotFound();
    }
    return this.reads.detail(movie, viewer);
  }

  create(
    input: CreateMovieDto,
    actor: AuthUser,
    requestId: string,
    now = new Date(),
  ): MovieDetailDto {
    const id = this.database.transaction((tx) => {
      const errors: FieldError[] = [];
      const directors = this.resolveCredits(tx, 'directors', input.directors, errors);
      const cast = this.resolveCredits(tx, 'cast', input.cast, errors);
      throwIfInvalid(errors);

      const columns = newMovieColumns(input);
      const movieId = this.repository.insertMovie(tx, {
        ...columns,
        createdAt: now,
        updatedAt: now,
      });
      this.repository.replaceGenres(tx, movieId, input.genreSlugs);
      this.repository.writeCredits(tx, movieId, { directors, cast }, now);

      this.audit.record(tx, {
        actor,
        action: 'movie.create',
        entityType: 'movie',
        entityId: movieId,
        diff: creationDiff(snapshotOf(columns, input.genreSlugs, directors, cast)),
        requestId,
      });
      return movieId;
    });
    return this.detail(id, actor);
  }

  /**
   * Partial update: only the fields in the body change. A body that changes nothing (all values
   * equal to the stored ones) writes nothing at all: no update, no audit entry.
   */
  update(
    id: number,
    input: UpdateMovieDto,
    actor: AuthUser,
    requestId: string,
    now = new Date(),
  ): MovieDetailDto {
    this.database.transaction((tx) => {
      const movie = this.repository.findById(id, tx);
      if (!movie || movie.deletedAt !== null) {
        throw movieNotFound();
      }
      const before = this.snapshot(movie, tx);

      const errors: FieldError[] = [];
      const directors =
        input.directors && this.resolveCredits(tx, 'directors', input.directors, errors);
      const cast = input.cast && this.resolveCredits(tx, 'cast', input.cast, errors);
      throwIfInvalid(errors);

      const after = applyUpdate(before, input, { directors, cast });
      const diff = diffFields(before, after);
      if (Object.keys(diff).length === 0) {
        return;
      }

      this.repository.updateMovie(tx, id, {
        ...changedColumns(diff, after),
        // A poster URL typed by an editor has no known licence or size.
        ...('posterUrl' in diff
          ? { posterLicense: null, posterWidth: null, posterHeight: null }
          : {}),
        updatedAt: now,
      });
      if ('genres' in diff) {
        this.repository.replaceGenres(tx, id, after.genres);
      }
      if ('directors' in diff || 'cast' in diff) {
        this.repository.writeCredits(tx, id, after, now);
      }
      this.audit.record(tx, {
        actor,
        action: 'movie.update',
        entityType: 'movie',
        entityId: id,
        diff,
        requestId,
      });
    });
    return this.detail(id, actor);
  }

  /** Soft delete. Deleting a movie that is already deleted (or unknown) is a 404. */
  remove(id: number, actor: AuthUser, requestId: string, now = new Date()): void {
    this.database.transaction((tx) => {
      if (!this.repository.softDelete(tx, id, now)) {
        throw movieNotFound();
      }
      this.audit.record(tx, {
        actor,
        action: 'movie.delete',
        entityType: 'movie',
        entityId: id,
        diff: { deletedAt: { from: null, to: now.toISOString() } },
        requestId,
      });
    });
  }

  /**
   * Undoes a soft delete. Restoring a movie that is not deleted is a no-op that returns it
   * (restore means "make it visible again", which it already is), with no audit entry.
   */
  restore(id: number, actor: AuthUser, requestId: string, now = new Date()): MovieDetailDto {
    this.database.transaction((tx) => {
      const movie = this.repository.findById(id, tx);
      if (!movie) {
        throw movieNotFound();
      }
      if (movie.deletedAt === null) {
        return;
      }
      this.repository.restore(tx, id, now);
      this.audit.record(tx, {
        actor,
        action: 'movie.restore',
        entityType: 'movie',
        entityId: id,
        diff: { deletedAt: { from: movie.deletedAt.toISOString(), to: null } },
        requestId,
      });
    });
    return this.detail(id, actor);
  }

  private snapshot(movie: MovieRecord, tx: AppTransaction): MovieSnapshot {
    const ids = [movie.id];
    return snapshotOf(
      movie,
      (this.repository.genresByMovie(ids, tx).get(movie.id) ?? []).map((genre) => genre.slug),
      this.repository.creditsByMovie(ids, 'director', tx).get(movie.id) ?? [],
      this.repository.creditsByMovie(ids, 'cast', tx).get(movie.id) ?? [],
    );
  }

  /**
   * Turns the form's credit entries into people, in order. `{ id }` must be an existing person;
   * `{ name }` reuses the person with that name, ignoring case, or creates one. The same person
   * twice in one list is an error. Problems are added to `errors` with the entry's path; the
   * caller throws them, which rolls back any person created here.
   */
  private resolveCredits(
    tx: AppTransaction,
    field: CreditField,
    entries: readonly CreditInputDto[],
    errors: FieldError[],
  ): PersonRef[] {
    const people: PersonRef[] = [];
    entries.forEach((entry, index) => {
      let person: PersonRef | undefined;
      if (entry.name !== undefined) {
        person =
          this.repository.findPersonByName(tx, entry.name) ??
          this.repository.insertPerson(tx, entry.name);
      } else if (entry.id !== undefined) {
        person = this.repository.findPersonById(tx, entry.id);
      }

      if (person === undefined) {
        errors.push({ path: `${field}.${index}.id`, message: `no person has id ${entry.id}` });
      } else if (people.some((listed) => listed.id === person.id)) {
        errors.push({
          path: `${field}.${index}.${entry.name !== undefined ? 'name' : 'id'}`,
          message: `${person.name} is already listed in ${field}`,
        });
      } else {
        people.push(person);
      }
    });
    return people;
  }
}

function throwIfInvalid(errors: FieldError[]): void {
  if (errors.length > 0) {
    throw new ProblemException({
      status: HttpStatus.BAD_REQUEST,
      detail: 'The request is invalid.',
      errors,
    });
  }
}
