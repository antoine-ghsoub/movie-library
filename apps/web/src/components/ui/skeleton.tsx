import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * A placeholder block. Decorative: wrap skeletons in a LoadingRegion
 * (src/components/feedback) so screen readers hear "Loading" once instead of nothing.
 */
function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn('rounded-md bg-muted motion-safe:animate-pulse', className)}
      {...props}
    />
  );
}

export { Skeleton };
