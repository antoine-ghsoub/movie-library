import { Controller, Get, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { RequestId } from '../../common/http/request-id.js';
import { SeedService } from '../../seed/seed.service.js';
import { SearchService } from '../search/search.service.js';
import { AdminService, exportFileName } from './admin.service.js';
import { AdminExportDto, AdminRuntimeDto, AdminStatsDto } from './dto/admin.dto.js';
import { RuntimeService } from './runtime.service.js';

/** Admin dashboard: statistics, runtime health, export and demo reset. */
@ApiTags('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly runtime: RuntimeService,
    private readonly seed: SeedService,
    private readonly search: SearchService,
  ) {}

  @Get('stats')
  @Roles('admin')
  @ApiOperation({ summary: 'Catalog and activity statistics for the dashboard charts' })
  @ApiOkResponse({ type: AdminStatsDto })
  getAdminStats(): AdminStatsDto {
    return this.admin.getStats();
  }

  @Get('runtime')
  @Roles('admin')
  @ApiOperation({ summary: 'Process memory, container memory, database size and AI counters' })
  @ApiOkResponse({ type: AdminRuntimeDto })
  getRuntime(): AdminRuntimeDto {
    return this.runtime.snapshot();
  }

  @Get('export')
  @Roles('admin')
  @ApiOperation({ summary: 'Download all data as JSON (no password hashes, no sessions)' })
  @ApiOkResponse({
    type: AdminExportDto,
    headers: {
      'Content-Disposition': {
        description: 'attachment; filename="movielib-export-<date>.json"',
        schema: { type: 'string' },
      },
    },
  })
  exportData(@Res({ passthrough: true }) response: Response): AdminExportDto {
    const now = new Date();
    response.setHeader('Content-Disposition', `attachment; filename="${exportFileName(now)}"`);
    return this.admin.exportData(now);
  }

  @Post('reset-demo')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Reset demo data (audited)',
    description: 'Restores the seed catalog and demo activity; keeps admin accounts.',
  })
  @ApiNoContentResponse({ description: 'Demo data restored.' })
  async resetDemoData(
    @CurrentUser() user: AuthUser,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.seed.resetDemoData(user, requestId);
    // After the commit: the people now have new ids, so cached AI answers are stale.
    this.search.forgetCatalogAnswers();
  }
}
