import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/access.decorators.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { AuditLogService } from './audit-log.service.js';
import { AuditEntryPage, AuditQueryDto } from './dto/audit-entry.dto.js';

/** Read side of the audit log. Entries are written by AuditService (common/audit). */
@ApiTags('admin')
@Controller('admin/audit-log')
export class AuditController {
  constructor(private readonly auditLog: AuditLogService) {}

  @Get()
  @Roles('admin')
  @ApiOperation({ summary: 'Audit log, newest first (the latest 5,000 entries are kept)' })
  @ApiOkResponse({ type: AuditEntryPage })
  @ApiProblems(400)
  listAuditLog(@Query() query: AuditQueryDto): AuditEntryPage {
    return this.auditLog.list(query);
  }
}
