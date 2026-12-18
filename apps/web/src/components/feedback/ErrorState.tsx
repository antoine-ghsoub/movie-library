import { RefreshCw, TriangleExclamationPoint } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ErrorStateProps {
  title?: string;
  description?: ReactNode;
  /** Shows a retry button, e.g. `() => query.refetch()`. */
  onRetry?: () => void;
  retryLabel?: string;
  /** Disables the button and says so while a retry is running. */
  isRetrying?: boolean;
  /** Compact variant for inline use, e.g. under a list when the next page failed. */
  size?: 'page' | 'inline';
  className?: string;
}

/** Something failed to load. Announced once (role="alert") so screen-reader users notice. */
export function ErrorState({
  title = 'Something went wrong',
  description = 'We could not load this. Check your connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  isRetrying = false,
  size = 'page',
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'mx-auto flex max-w-md flex-col items-center gap-2 text-center',
        size === 'page' ? 'px-4 py-16' : 'py-6',
        className,
      )}
    >
      <TriangleExclamationPoint
        className={cn('text-destructive', size === 'page' ? 'mb-2 size-8' : 'size-5')}
        aria-hidden
      />
      <p className={cn('font-semibold', size === 'page' && 'font-display text-2xl tracking-tight')}>
        {title}
      </p>
      {description && <div className="text-sm text-muted-foreground">{description}</div>}
      {onRetry && (
        <Button
          variant="outline"
          size={size === 'page' ? 'default' : 'sm'}
          className="mt-3"
          onClick={onRetry}
          disabled={isRetrying}
        >
          <RefreshCw className={cn(isRetrying && 'motion-safe:animate-spin')} aria-hidden />
          {isRetrying ? 'Retrying…' : retryLabel}
        </Button>
      )}
    </div>
  );
}
