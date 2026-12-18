import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/auth/access.decorators.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { HealthResponse, ReadyResponse } from './health.dto.js';

/** Liveness and readiness probes. Served outside the /api/v1 prefix (see app.setup.ts). */
@ApiTags('health')
@Controller()
@Public()
// Probes run every few seconds from the container runtime; they must never be rate limited.
@SkipThrottle()
export class HealthController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get('health')
  @ApiOkResponse({ type: HealthResponse })
  getHealth(): HealthResponse {
    return { status: 'ok', version: this.config.version, gitSha: this.config.gitSha };
  }

  // Placeholder: readiness checks (database, seed, AI mode) are added by the modules that own them.
  @Get('ready')
  @ApiOkResponse({ type: ReadyResponse })
  getReadiness(): ReadyResponse {
    return { status: 'ready' };
  }
}
