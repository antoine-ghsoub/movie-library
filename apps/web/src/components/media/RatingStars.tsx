import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RatingStarsProps {
  /** Average score from 0 to 10, or null when nobody has rated the film yet. */
  value: number | null;
  /** Number of ratings behind the average. */
  count?: number;
  /** Show the number ("7.4") and count next to the stars. */
  showValue?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

const numberFormat = new Intl.NumberFormat('en');

/** Fill of each of the five stars (1, 0.5 or 0) for a 0..10 score, to the nearest half star. */
export function starFills(value: number): number[] {
  const halfStars = Math.round(Math.min(Math.max(value, 0), 10));
  return Array.from(
    { length: 5 },
    (_, index) => Math.min(Math.max(halfStars - index * 2, 0), 2) / 2,
  );
}

export function describeRating(value: number | null, count?: number): string {
  if (value === null || count === 0) return 'No ratings yet';
  const average = `Rated ${value.toFixed(1)} out of 10`;
  if (count === undefined) return average;
  return `${average} from ${numberFormat.format(count)} ${count === 1 ? 'rating' : 'ratings'}`;
}

/**
 * Read-only rating: a 0..10 average shown as five stars with halves. The whole thing is one
 * image to assistive technology, named by `describeRating` ("Rated 7.4 out of 10 from 12
 * ratings"), so screen readers never read five separate star icons.
 */
export function RatingStars({
  value,
  count,
  showValue = true,
  size = 'sm',
  className,
}: RatingStarsProps) {
  const fills = starFills(value ?? 0);
  const starSize = size === 'sm' ? 'size-3.5' : 'size-5';
  const unrated = value === null || count === 0;

  return (
    <span
      role="img"
      aria-label={describeRating(value, count)}
      className={cn(
        'inline-flex items-center gap-1.5',
        size === 'sm' ? 'text-xs' : 'text-sm',
        className,
      )}
    >
      <span className="inline-flex items-center gap-px">
        {fills.map((fill, index) => (
          <span key={index} className={cn('relative inline-flex', starSize)}>
            <Star className={cn(starSize, 'text-input')} strokeWidth={1.75} />
            {fill > 0 && (
              <span
                className="absolute inset-y-0 left-0 overflow-hidden"
                style={{ width: `${fill * 100}%` }}
              >
                <Star className={cn(starSize, 'fill-primary text-primary')} strokeWidth={1.75} />
              </span>
            )}
          </span>
        ))}
      </span>
      {showValue && (
        <span className="tnum text-muted-foreground">
          {unrated ? (
            'No ratings'
          ) : (
            <>
              <span className="font-semibold text-foreground">{value.toFixed(1)}</span>
              {count !== undefined && <> ({numberFormat.format(count)})</>}
            </>
          )}
        </span>
      )}
    </span>
  );
}
