import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * The page's one <h1>. After each navigation the route announcer moves keyboard focus here
 * (it is focusable from script, not with Tab), so screen-reader and keyboard users start at
 * the new content. Render it straight away, also while the page's data is loading.
 */
export function PageHeading({ className, children, ...props }: ComponentProps<'h1'>) {
  return (
    <h1
      tabIndex={-1}
      data-page-heading=""
      className={cn(
        'font-display text-3xl leading-tight font-semibold tracking-tight sm:text-4xl',
        // Focus is moved here by script; a ring around a heading would only distract.
        'focus:outline-none',
        className,
      )}
      {...props}
    >
      {children}
    </h1>
  );
}
