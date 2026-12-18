import { Injectable } from '@nestjs/common';
import { ROLES, type GenreSlug, type Role } from '../../common/domain.js';
import { AuditLogService } from '../audit/audit-log.service.js';
import { AdminRepository } from './admin.repository.js';
import type {
  AdminExportDto,
  AdminStatsDto,
  DecadeCountDto,
  RoleCountDto,
  ScoreCountDto,
} from './dto/admin.dto.js';

/** Movies need this many ratings to appear in "top rated", so one 10/10 does not top the chart. */
export const TOP_RATED_MIN_RATINGS = 3;
const TOP_LIST_LENGTH = 10;
const RECENT_ACTIVITY_LENGTH = 10;

/** Bumped when the shape of the export file changes. */
export const EXPORT_FORMAT_VERSION = 1;

/** `movielib-export-2026-12-18.json` (UTC date). */
export function exportFileName(now: Date): string {
  return `movielib-export-${now.toISOString().slice(0, 10)}.json`;
}

// Charts need complete axes: these fill in the categories the GROUP BY queries return no row for.

function everyRole(rows: readonly RoleCountDto[]): RoleCountDto[] {
  const counts = new Map(rows.map((row) => [row.role, row.count]));
  return ROLES.map((role: Role) => ({ role, count: counts.get(role) ?? 0 }));
}

function everyScore(rows: readonly ScoreCountDto[]): ScoreCountDto[] {
  const counts = new Map(rows.map((row) => [row.score, row.count]));
  return Array.from({ length: 10 }, (_, i) => ({ score: i + 1, count: counts.get(i + 1) ?? 0 }));
}

/** From the oldest to the newest decade that has movies, with empty decades in between. */
function everyDecade(rows: readonly DecadeCountDto[]): DecadeCountDto[] {
  if (rows.length === 0) {
    return [];
  }
  const counts = new Map(rows.map((row) => [row.decade, row.count]));
  const first = rows[0]!.decade;
  const last = rows.at(-1)!.decade;
  const decades: DecadeCountDto[] = [];
  for (let decade = first; decade <= last; decade += 10) {
    decades.push({ decade, count: counts.get(decade) ?? 0 });
  }
  return decades;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly repository: AdminRepository,
    private readonly auditLog: AuditLogService,
  ) {}

  getStats(): AdminStatsDto {
    return {
      totals: this.repository.totals(),
      usersByRole: everyRole(this.repository.usersByRole()),
      moviesPerGenre: this.repository.moviesPerGenre(),
      moviesPerDecade: everyDecade(this.repository.moviesPerDecade()),
      ratingsHistogram: everyScore(this.repository.ratingsPerScore()),
      topRated: this.repository
        .topRated(TOP_RATED_MIN_RATINGS, TOP_LIST_LENGTH)
        .map((movie) => ({ ...movie, ratingAvg: Math.round(movie.ratingAvg * 10) / 10 })),
      mostWatchlisted: this.repository.mostWatchlisted(TOP_LIST_LENGTH),
      recentActivity: this.auditLog.latest(RECENT_ACTIVITY_LENGTH),
    };
  }

  /**
   * Everything except secrets: users carry no e-mail address or password hash, and sessions and
   * the audit log are left out. The queries run back to back without yielding to the event loop,
   * so no request can write in between: the file is a consistent snapshot.
   */
  exportData(now: Date): AdminExportDto {
    const genresByMovie = new Map<number, GenreSlug[]>();
    for (const { movieId, slug } of this.repository.exportMovieGenres()) {
      const slugs = genresByMovie.get(movieId) ?? [];
      slugs.push(slug);
      genresByMovie.set(movieId, slugs);
    }

    return {
      exportedAt: now.toISOString(),
      formatVersion: EXPORT_FORMAT_VERSION,
      movies: this.repository
        .exportMovies()
        .map((movie) => ({ ...movie, genres: genresByMovie.get(movie.id) ?? [] })),
      people: this.repository.exportPeople(),
      credits: this.repository.exportCredits(),
      users: this.repository.exportUsers(),
      ratings: this.repository.exportRatings(),
      reviews: this.repository.exportReviews(),
      watchlistItems: this.repository.exportWatchlistItems(),
    };
  }
}
