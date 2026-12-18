import { Link } from 'react-router';
import { cn } from '@/lib/utils';

interface GenreBadgeProps {
  name: string;
  /** Makes the badge a link, e.g. to the catalog filtered by this genre (`/?genre=drama`). */
  to?: string;
  className?: string;
}

const badgeClasses =
  'ticket inline-flex h-6 items-center px-2.5 text-xs font-medium text-foreground [--ticket-bg:var(--color-secondary)]';

/** A genre as a small ticket stub; optionally a link. */
export function GenreBadge({ name, to, className }: GenreBadgeProps) {
  if (to) {
    return (
      <Link
        to={to}
        className={cn(badgeClasses, 'hover:[--ticket-bg:var(--color-accent)]', className)}
      >
        {name}
      </Link>
    );
  }
  return <span className={cn(badgeClasses, className)}>{name}</span>;
}
