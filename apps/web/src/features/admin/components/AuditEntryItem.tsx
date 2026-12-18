import { Link } from 'react-router';
import type { AuditEntry } from '@/api';
import { actionLabel, entityLabel } from '@/features/admin/audit-labels';
import { AuditDiff } from '@/features/admin/components/AuditDiff';
import { DateTime } from '@/features/admin/components/DateTime';
import { RequestId } from '@/features/admin/components/RequestId';
import { writeAuditFilters, type AuditFilters } from '@/features/admin/filters';

const linkClasses = 'text-primary underline underline-offset-4 hover:no-underline';

function Entity({ entry }: { entry: AuditEntry }) {
  const label = entityLabel(entry.entityType);
  if (entry.entityId === null) return <>{label}</>;
  // Films have a page (admins also see deleted ones); other entities do not.
  if (entry.entityType === 'movie') {
    return (
      <Link to={`/movies/${entry.entityId}`} className={linkClasses}>
        {label} #{entry.entityId}
      </Link>
    );
  }
  return (
    <>
      {label} #{entry.entityId}
    </>
  );
}

interface AuditEntryItemProps {
  entry: AuditEntry;
  /** The list's current filters, so "only this person" keeps the others. */
  filters: AuditFilters;
}

/** One audit log entry: what happened, to what, by whom, when, and what changed. */
export function AuditEntryItem({ entry, filters }: AuditEntryItemProps) {
  const headingId = `audit-${entry.id}`;
  return (
    <article
      aria-labelledby={headingId}
      className="grid gap-3 rounded-xl border border-border bg-card p-4"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id={headingId} className="font-semibold">
          {actionLabel(entry.action)}
        </h3>
        <span className="text-sm text-muted-foreground">
          <DateTime value={entry.createdAt} />
        </span>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">By</dt>
        <dd>
          {entry.actor ? (
            <Link
              to={{ search: `?${writeAuditFilters({ ...filters, actor: entry.actor.id })}` }}
              className={linkClasses}
            >
              {entry.actor.displayName}
              <span className="sr-only"> (show only their actions)</span>
            </Link>
          ) : (
            'The system'
          )}
        </dd>
        <dt className="text-muted-foreground">On</dt>
        <dd>
          <Entity entry={entry} />
        </dd>
        {entry.requestId && (
          <>
            <dt className="text-muted-foreground">Request</dt>
            <dd>
              <RequestId id={entry.requestId} />
            </dd>
          </>
        )}
      </dl>
      {entry.diff && <AuditDiff diff={entry.diff} />}
    </article>
  );
}
