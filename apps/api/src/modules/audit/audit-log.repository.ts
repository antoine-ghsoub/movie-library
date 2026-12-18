import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, lt, type SQL } from 'drizzle-orm';
import { DatabaseService } from '../../db/database.service.js';
import { auditLog, users, type AuditDiff } from '../../db/schema.js';

export interface AuditLogFilters {
  action?: string;
  entityType?: string;
  actorId?: number;
}

export interface AuditLogRow {
  id: number;
  createdAt: Date;
  actorId: number | null;
  actorDisplayName: string | null;
  action: string;
  entityType: string;
  entityId: number | null;
  diff: AuditDiff | null;
  requestId: string | null;
}

/** Read side of the audit log (entries are written by AuditService in common/audit). */
@Injectable()
export class AuditLogRepository {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Entries newest first. The id orders them: it is AUTOINCREMENT, so it grows with every insert
   * and is never reused. `beforeId` is the keyset position (the last id of the previous page).
   */
  list(filters: AuditLogFilters, limit: number, beforeId?: number): AuditLogRow[] {
    const where = and(this.where(filters), beforeId ? lt(auditLog.id, beforeId) : undefined);
    return this.database.db
      .select({
        id: auditLog.id,
        createdAt: auditLog.createdAt,
        actorId: auditLog.actorId,
        actorDisplayName: users.displayName,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
        diff: auditLog.diff,
        requestId: auditLog.requestId,
      })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(limit)
      .all();
  }

  count(filters: AuditLogFilters): number {
    const row = this.database.db
      .select({ value: count() })
      .from(auditLog)
      .where(this.where(filters))
      .get();
    return row?.value ?? 0;
  }

  private where(filters: AuditLogFilters): SQL | undefined {
    return and(
      filters.action !== undefined ? eq(auditLog.action, filters.action) : undefined,
      filters.entityType !== undefined ? eq(auditLog.entityType, filters.entityType) : undefined,
      filters.actorId !== undefined ? eq(auditLog.actorId, filters.actorId) : undefined,
    );
  }
}
