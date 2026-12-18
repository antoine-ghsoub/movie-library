import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Shared look for single- and multi-line text fields. */
export const fieldClasses = cn(
  'w-full min-w-0 rounded-md border border-input bg-card px-3 text-base text-foreground md:text-sm',
  'shadow-[inset_0_1px_2px_rgb(0_0_0/0.12)] motion-colors',
  'placeholder:text-muted-foreground',
  'disabled:cursor-not-allowed disabled:opacity-50',
  'aria-invalid:border-destructive',
);

function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldClasses,
        'h-10 py-2',
        'file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
