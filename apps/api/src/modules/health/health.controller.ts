import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../../common/auth/access.decorators.js';
import { HealthResponse, ReadyResponse } from './health.dto.js';
import { HealthService } from './health.service.js';

/** Liveness and readiness probes. Served outside the /api/v1 prefix (see app.setup.ts). */
@ApiTags('health')
@Controller()
@Public()
// Probes run every few seconds from the container runtime; they must never be rate limited.
@SkipThrottle()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('health')
  @ApiOperation({ description: 'Liveness: the process is up. Does not touch the database.' })
  @ApiOkResponse({ type: HealthResponse })
  getHealth(): HealthResponse {
    return this.health.liveness();
  }

  // The 503 carries the same JSON body. It is described in prose rather than as a response:
  // the contract documents every 4xx/5xx as problem+json, and this one is not an error.
  @Get('ready')
  @ApiOperation({
    description:
      'Readiness: the database answers and the seed has been applied. While that is not the ' +
      'case the same body comes back with `status: "starting"` and HTTP 503.',
  })
  @ApiOkResponse({ type: ReadyResponse })
  getReadiness(@Res({ passthrough: true }) response: Response): ReadyResponse {
    const readiness = this.health.readiness();
    if (readiness.status !== 'ready') {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return readiness;
  }
}
