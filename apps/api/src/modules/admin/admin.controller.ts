/* eslint-disable @typescript-eslint/no-unused-vars -- contract stub: parameters are used once implemented */
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotImplementedException,
  Post,
  Res,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../../common/auth/access.decorators.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { RequestId } from '../../common/http/request-id.js';
import { AdminExportDto, AdminRuntimeDto, AdminStatsDto } from './dto/admin.dto.js';

/** Admin dashboard: statistics, runtime health, export and demo reset. */
@ApiTags('admin')
@Controller('admin')
export class AdminController {
  @Get('stats')
  @Roles('admin')
  @ApiOperation({ summary: 'Catalog and activity statistics for the dashboard charts' })
  @ApiOkResponse({ type: AdminStatsDto })
  getAdminStats(): AdminStatsDto {
    throw new NotImplementedException();
  }

  @Get('runtime')
  @Roles('admin')
  @ApiOperation({ summary: 'Process memory, container memory, database size and AI counters' })
  @ApiOkResponse({ type: AdminRuntimeDto })
  getRuntime(): AdminRuntimeDto {
    throw new NotImplementedException();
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
    throw new NotImplementedException();
  }

  @Post('reset-demo')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Reset demo data (audited)',
    description: 'Restores the seed catalog and demo activity; keeps admin accounts.',
  })
  @ApiNoContentResponse({ description: 'Demo data restored.' })
  resetDemoData(@CurrentUser() user: AuthUser, @RequestId() requestId: string): Promise<void> {
    throw new NotImplementedException();
  }
}
