import { formatDateTime, formatRelativeTime } from '@/features/admin/format';

/**
 * "5 minutes ago", with the exact time on hover (title) and for screen readers (visually hidden
 * text, since a title is not reliably read).
 */
export function DateTime({ value }: { value: string }) {
  const absolute = formatDateTime(value);
  return (
    <time dateTime={value} title={absolute}>
      {formatRelativeTime(value)}
      <span className="sr-only"> ({absolute})</span>
    </time>
  );
}
