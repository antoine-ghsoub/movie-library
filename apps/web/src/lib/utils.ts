import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Joins class names and resolves Tailwind conflicts, so a caller's `className` wins over a
 * component's defaults: `cn('px-2 text-sm', 'px-4')` gives `'text-sm px-4'`.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
