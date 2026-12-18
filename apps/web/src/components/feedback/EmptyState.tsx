import { Popcorn, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** A next step, e.g. a "Clear filters" button or a link back to the catalog. */
  action?: ReactNode;
  icon?: LucideIcon;
  /** Heading level inside the page (the page's own h1 comes first). */
  headingLevel?: 2 | 3;
  className?: string;
}

/** Shown when a list loaded fine but has nothing in it. */
export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Popcorn,
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div
      className={cn(
        'mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center',
        className,
      )}
    >
      <span className="ticket mb-2 flex h-12 w-16 items-center justify-center text-primary [--ticket-bg:var(--color-highlight)]">
        <Icon className="size-6" aria-hidden />
      </span>
      <Heading className="font-display text-2xl font-semibold tracking-tight">{title}</Heading>
      {description && <div className="text-muted-foreground">{description}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
