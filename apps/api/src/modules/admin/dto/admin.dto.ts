import { ApiProperty } from '@nestjs/swagger';
import { ROLES, type Role } from '../../../common/domain.js';
import { GenreRefDto } from '../../genres/dto/genre.dto.js';
import { AuditEntryDto } from '../../audit/dto/audit-entry.dto.js';

// ---- GET /admin/stats: chart-friendly arrays, one per chart ----

export class StatsTotalsDto {
  @ApiProperty({ description: 'Movies not deleted.', example: 500 })
  movies!: number;

  @ApiProperty({ example: 2 })
  deletedMovies!: number;

  @ApiProperty({ example: 3200 })
  people!: number;

  @ApiProperty({ example: 48 })
  users!: number;

  @ApiProperty({ example: 1500 })
  ratings!: number;

  @ApiProperty({ example: 120 })
  reviews!: number;

  @ApiProperty({ example: 3 })
  hiddenReviews!: number;

  @ApiProperty({ example: 230 })
  watchlistItems!: number;
}

export class GenreCountDto extends GenreRefDto {
  @ApiProperty({ example: 57 })
  count!: number;
}

export class DecadeCountDto {
  @ApiProperty({ description: 'First year of the decade.', example: 1990 })
  decade!: number;

  @ApiProperty({ example: 64 })
  count!: number;
}

export class ScoreCountDto {
  @ApiProperty({ minimum: 1, maximum: 10, example: 8 })
  score!: number;

  @ApiProperty({ example: 310 })
  count!: number;
}

export class TopRatedMovieDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'Blade Runner' })
  title!: string;

  @ApiProperty({ example: 1982 })
  year!: number;

  @ApiProperty({ example: 8.7 })
  ratingAvg!: number;

  @ApiProperty({ example: 21 })
  ratingCount!: number;
}

export class RoleCountDto {
  @ApiProperty({ enum: ROLES, enumName: 'Role', example: 'member' })
  role!: Role;

  @ApiProperty({ example: 44 })
  count!: number;
}

export class WatchlistedMovieDto {
  @ApiProperty({ example: 42 })
  id!: number;

  @ApiProperty({ example: 'Blade Runner' })
  title!: string;

  @ApiProperty({ example: 1982 })
  year!: number;

  @ApiProperty({ description: 'Watchlists the movie is on.', example: 9 })
  count!: number;
}

export class AdminStatsDto {
  @ApiProperty({ type: () => StatsTotalsDto })
  totals!: StatsTotalsDto;

  @ApiProperty({
    type: () => RoleCountDto,
    isArray: true,
    description: 'Exactly one entry per role, lowest rank first (count 0 included).',
  })
  usersByRole!: RoleCountDto[];

  @ApiProperty({ type: () => GenreCountDto, isArray: true, description: 'All genres, by name.' })
  moviesPerGenre!: GenreCountDto[];

  @ApiProperty({ type: () => DecadeCountDto, isArray: true, description: 'Oldest decade first.' })
  moviesPerDecade!: DecadeCountDto[];

  @ApiProperty({
    type: () => ScoreCountDto,
    isArray: true,
    description: 'Exactly 10 entries, scores 1 to 10 (count 0 included).',
  })
  ratingsHistogram!: ScoreCountDto[];

  @ApiProperty({
    type: () => TopRatedMovieDto,
    isArray: true,
    description: 'Up to 10 movies with at least 3 ratings, best first.',
  })
  topRated!: TopRatedMovieDto[];

  @ApiProperty({
    type: () => WatchlistedMovieDto,
    isArray: true,
    description: 'Up to 10 movies on the most watchlists, most first.',
  })
  mostWatchlisted!: WatchlistedMovieDto[];

  @ApiProperty({ type: () => AuditEntryDto, isArray: true, description: 'Latest 10 entries.' })
  recentActivity!: AuditEntryDto[];
}

// ---- GET /admin/runtime ----

export class ProcessMemoryDto {
  @ApiProperty({ example: 120_000_000 })
  rssBytes!: number;

  @ApiProperty({ example: 40_000_000 })
  heapUsedBytes!: number;

  @ApiProperty({ example: 60_000_000 })
  heapTotalBytes!: number;

  @ApiProperty({ example: 5_000_000 })
  externalBytes!: number;
}

/** From /sys/fs/cgroup (cgroup v2); null where the file does not exist (outside a container). */
export class CgroupMemoryDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'memory.current',
    example: 150_000_000,
  })
  currentBytes!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'memory.peak', example: 210_000_000 })
  peakBytes!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'memory.max; null when unlimited.',
    example: 536_870_912,
  })
  limitBytes!: number | null;
}

export class DatabaseSizeDto {
  @ApiProperty({ example: 4_200_000 })
  fileBytes!: number;

  @ApiProperty({ description: 'Size of the -wal file.', example: 120_000 })
  walBytes!: number;
}

export class AiCountersDto {
  @ApiProperty({
    enum: ['live', 'fake', 'disabled'],
    enumName: 'AiMode',
    description:
      '`live`: the AI endpoint is configured. `fake`: it is not, and a local parser answers ' +
      '(development and tests). `disabled`: it is not, in production; searches use the rule-based fallback.',
  })
  mode!: 'live' | 'fake' | 'disabled';

  @ApiProperty({ description: 'Calls sent to the AI endpoint since start.', example: 12 })
  calls!: number;

  @ApiProperty({ description: 'Calls that failed (timeout, error, invalid answer).', example: 1 })
  failures!: number;

  @ApiProperty({ description: 'Answers served from the cache.', example: 4 })
  cacheHits!: number;

  @ApiProperty({ description: 'Requests waiting in the queue right now.', example: 0 })
  queued!: number;

  @ApiProperty({
    description: 'Answers produced by the rule-based fallback instead of the AI.',
    example: 2,
  })
  fallbacks!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the AI endpoint was last called; null if never.',
    example: '2026-01-01T12:00:00.000Z',
  })
  lastCallAt!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'How long the last AI call took, in milliseconds; null if never.',
    example: 9800,
  })
  lastDurationMs!: number | null;
}

/** From perf_hooks.monitorEventLoopDelay, over the whole uptime. */
export class EventLoopDelayDto {
  @ApiProperty({ description: 'Median delay in milliseconds.', example: 10.2 })
  p50Ms!: number;

  @ApiProperty({ description: '99th percentile delay in milliseconds.', example: 14.8 })
  p99Ms!: number;
}

export class AdminRuntimeDto {
  @ApiProperty({ example: '1.0.0' })
  version!: string;

  @ApiProperty({ example: 'unknown' })
  gitSha!: string;

  @ApiProperty({ example: 3600 })
  uptimeSeconds!: number;

  @ApiProperty({ example: 'v22.16.0' })
  nodeVersion!: string;

  @ApiProperty({ type: () => EventLoopDelayDto })
  eventLoopDelay!: EventLoopDelayDto;

  @ApiProperty({ type: () => ProcessMemoryDto })
  memory!: ProcessMemoryDto;

  @ApiProperty({ type: () => CgroupMemoryDto })
  cgroup!: CgroupMemoryDto;

  @ApiProperty({ type: () => DatabaseSizeDto })
  database!: DatabaseSizeDto;

  @ApiProperty({ type: () => AiCountersDto })
  ai!: AiCountersDto;
}

// ---- GET /admin/export ----

const RECORDS = { type: 'array', items: { type: 'object', additionalProperties: true } } as const;

/**
 * Full JSON export (downloaded as a file). Records mirror the database tables in camelCase;
 * password hashes and session tokens are never included.
 */
export class AdminExportDto {
  @ApiProperty({ format: 'date-time', example: '2026-12-18T10:00:00.000Z' })
  exportedAt!: string;

  @ApiProperty({ description: 'Format version of this file.', example: 1 })
  formatVersion!: number;

  @ApiProperty(RECORDS)
  movies!: Record<string, unknown>[];

  @ApiProperty(RECORDS)
  people!: Record<string, unknown>[];

  @ApiProperty(RECORDS)
  credits!: Record<string, unknown>[];

  @ApiProperty(RECORDS)
  users!: Record<string, unknown>[];

  @ApiProperty(RECORDS)
  ratings!: Record<string, unknown>[];

  @ApiProperty(RECORDS)
  reviews!: Record<string, unknown>[];

  @ApiProperty(RECORDS)
  watchlistItems!: Record<string, unknown>[];
}
