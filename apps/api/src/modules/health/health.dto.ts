import { ApiProperty } from '@nestjs/swagger';

export const READINESS_STATUSES = ['ready', 'starting'] as const;
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

/** How the AI search is served: the real endpoint, the deterministic fake, or not at all. */
export const AI_MODES = ['live', 'fake', 'disabled'] as const;
export type AiMode = (typeof AI_MODES)[number];

export class HealthResponse {
  @ApiProperty({ enum: ['ok'], example: 'ok' })
  status!: 'ok';

  @ApiProperty({ description: 'Application version (APP_VERSION).', example: '1.0.0' })
  version!: string;

  @ApiProperty({ description: 'Git commit the build came from (GIT_SHA).', example: 'unknown' })
  gitSha!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'When the image was built (BUILD_TIME), or null when not set.',
    example: '2026-12-18T12:00:00Z',
  })
  builtAt!: string | null;

  @ApiProperty({
    type: 'integer',
    description: 'Seconds since the process started.',
    example: 3600,
  })
  uptimeS!: number;
}

export class ReadyResponse {
  @ApiProperty({
    enum: READINESS_STATUSES,
    description: '`ready` (HTTP 200) or `starting` (HTTP 503).',
    example: 'ready',
  })
  status!: ReadinessStatus;

  @ApiProperty({ enum: ['ok', 'error'], description: 'Whether the database answered `SELECT 1`.' })
  db!: 'ok' | 'error';

  @ApiProperty({ description: 'Whether the seed snapshot has been applied to the database.' })
  seeded!: boolean;

  @ApiProperty({
    enum: AI_MODES,
    description: 'AI search: the real endpoint, the fake adapter, or switched off in production.',
  })
  ai!: AiMode;

  @ApiProperty({ description: 'Application version (APP_VERSION).', example: '1.0.0' })
  version!: string;

  @ApiProperty({ description: 'Git commit the build came from (GIT_SHA).', example: 'unknown' })
  gitSha!: string;
}
