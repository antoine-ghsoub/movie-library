import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FilterChipProps {
  /** What the filter is, e.g. "Drama" or "1990–1999". */
  label: string;
  onRemove: () => void;
  className?: string;
}

/**
 * An active filter shown as a ticket stub; pressing it removes the filter. The accessible name
 * ("Remove filter: Drama") starts with the action and still contains the visible label.
 * After removal the chip disappears: move focus to a sensible place (the next chip, or the
 * filter controls) in the parent.
 */
export function FilterChip({ label, onRemove, className }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remove filter: ${label}`}
      className={cn(
        'ticket inline-flex h-8 items-center gap-2 pr-2.5 pl-3.5 text-sm font-medium text-foreground',
        '[--ticket-bg:var(--color-highlight)] hover:[--ticket-bg:var(--color-accent)]',
        className,
      )}
    >
      <span>{label}</span>
      <span className="perforation flex h-4 items-center pl-2 text-muted-foreground" aria-hidden>
        <X className="size-3.5" />
      </span>
    </button>
  );
}
