import { Injectable } from '@nestjs/common';
import { lte, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../db/connection.js';
import { auditLog, type AuditDiff } from '../../db/schema.js';

/** The audit log keeps the newest entries only, to bound its size on a small disk. */
export const AUDIT_LOG_MAX_ROWS = 5000;

export interface AuditEntry {
  /** Who did it; null for the system (seed, startup tasks). Pass the AuthUser. */
  actor: { id: number } | null;
  /** Dotted verb: `movie.create`, `movie.update`, `movie.delete`, `review.hide`, `user.role_change`. */
  action: string;
  /** `movie`, `review`, `user`, ... */
  entityType: string;
  entityId: number | null;
  /** Changed fields, usually from diffFields(); null when there is nothing field-level to show. */
  diff?: AuditDiff | null;
  /** From the `@RequestId()` decorator, to correlate with the logs. */
  requestId?: string | null;
}

@Injectable()
export class AuditService {
  /**
   * Writes an audit entry with the caller's transaction, so the entry exists if and only if the
   * change it describes was committed:
   *
   *   this.database.transaction((tx) => {
   *     tx.update(movies).set(changes).where(eq(movies.id, id)).run();
   *     this.audit.record(tx, { actor: user, action: 'movie.update', entityType: 'movie',
   *       entityId: id, diff: diffFields(before, after), requestId });
   *   });
   */
  record(tx: DbExecutor, entry: AuditEntry): void {
    tx.insert(auditLog)
      .values({
        actorId: entry.actor?.id ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        diff: entry.diff ?? null,
        requestId: entry.requestId ?? null,
      })
      .run();

    // Prune: delete everything at or below the id of the (MAX + 1)-th newest row. When there are
    // fewer rows the subquery is NULL and nothing is deleted. Uses the primary key only.
    tx.delete(auditLog)
      .where(
        lte(
          auditLog.id,
          sql`(select id from audit_log order by id desc limit 1 offset ${AUDIT_LOG_MAX_ROWS})`,
        ),
      )
      .run();
  }
}
