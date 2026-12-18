import type { AuditEntry } from '@/api';
import { fieldLabel } from '@/features/admin/audit-labels';
import { formatDateTime } from '@/features/admin/format';

type Diff = NonNullable<AuditEntry['diff']>;

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * One side of a change as plain text. The diff is JSON written by the server from user input
 * (titles, overviews), so it is only ever rendered as text, never as markup.
 */
export function formatDiffValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return ISO_DATE_TIME.test(value) ? formatDateTime(value) : value;
  if (Array.isArray(value)) {
    const items = value.map(formatDiffValue).filter((item) => item !== null);
    return items.length > 0 ? items.join(', ') : null;
  }
  return JSON.stringify(value);
}

function Value({ value }: { value: unknown }) {
  const text = formatDiffValue(value);
  return text === null ? (
    <span className="text-muted-foreground italic">empty</span>
  ) : (
    <span className="break-words whitespace-pre-wrap">{text}</span>
  );
}

/** The changed fields of an audit entry, each as "from → to". */
export function AuditDiff({ diff }: { diff: Diff }) {
  const fields = Object.entries(diff);
  if (fields.length === 0) return null;

  return (
    <dl className="grid gap-2 rounded-lg bg-muted/60 p-3 text-sm">
      {fields.map(([field, change]) => (
        <div key={field} className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[10rem_1fr]">
          <dt className="font-medium">{fieldLabel(field)}</dt>
          <dd className="min-w-0">
            <span className="text-muted-foreground">
              <Value value={change.from} />
            </span>
            <span aria-hidden className="px-2 text-primary">
              →
            </span>
            <span className="sr-only"> changed to </span>
            <Value value={change.to} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
