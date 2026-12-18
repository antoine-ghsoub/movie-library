import { Injectable } from '@nestjs/common';
import { decodeCursor } from '../../common/pagination/cursor.js';
import { buildPage } from '../../common/pagination/page.js';
import type { AuditEntryDto, AuditEntryPage, AuditQueryDto } from './dto/audit-entry.dto.js';
import { AuditLogRepository, type AuditLogRow } from './audit-log.repository.js';

/** The only order of the audit log; stamped into cursors. */
const NEWEST_FIRST = 'newest';

function toDto(row: AuditLogRow): AuditEntryDto {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    // The actor is null for system actions, and once the acting account has been deleted.
    actor:
      row.actorId !== null && row.actorDisplayName !== null
        ? { id: row.actorId, displayName: row.actorDisplayName }
        : null,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    diff: row.diff,
    requestId: row.requestId,
  };
}

@Injectable()
export class AuditLogService {
  constructor(private readonly repository: AuditLogRepository) {}

  list(query: AuditQueryDto): AuditEntryPage {
    const filters = { action: query.action, entityType: query.entityType, actorId: query.actor };
    const cursor = query.cursor ? decodeCursor(query.cursor, NEWEST_FIRST) : null;
    const rows = this.repository.list(filters, query.limit + 1, cursor?.id);
    const page = buildPage(rows, {
      limit: query.limit,
      total: this.repository.count(filters),
      sort: NEWEST_FIRST,
      // The id alone orders the list, so the cursor carries no separate sort value.
      keyOf: (row) => ({ value: null, id: row.id }),
    });
    return { ...page, items: page.items.map(toDto) };
  }

  /** The latest entries, for the admin dashboard. */
  latest(limit: number): AuditEntryDto[] {
    return this.repository.list({}, limit).map(toDto);
  }
}
