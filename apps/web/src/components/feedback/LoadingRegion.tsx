import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface LoadingRegionProps {
  /** What screen readers hear instead of the skeletons. */
  label?: string;
  /** Skeleton placeholders shaped like the content that is coming. */
  children: ReactNode;
  className?: string;
}

/**
 * Wraps skeleton placeholders: they are hidden from assistive technology and replaced by one
 * short status message.
 */
export function LoadingRegion({ label = 'Loading…', children, className }: LoadingRegionProps) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

/** A few lines of text-shaped skeleton; the last line is shorter, like a paragraph. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('grid gap-2', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={cn('h-4', index === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}
