import { useState, type CSSProperties } from 'react';
import { GeneratedPoster } from '@/components/media/GeneratedPoster';
import { usePosterMode } from '@/components/media/poster-mode';
import { cn } from '@/lib/utils';

export interface PosterImageProps {
  title: string;
  year?: number | null;
  /** Poster URL from the API; null or empty shows the generated poster. */
  src?: string | null;
  /**
   * For the few posters visible without scrolling (first grid row, detail page): load at once
   * with high fetch priority instead of lazily.
   */
  priority?: boolean;
  /** Show the generated poster even when there is a URL (also set app-wide by PosterModeContext). */
  forceGenerated?: boolean;
  /** Intrinsic size hints; the box is always 2:3 and fills its container's width. */
  width?: number;
  height?: number;
  className?: string;
  /** e.g. `{ viewTransitionName: 'poster-42' }` for a shared-element transition. */
  style?: CSSProperties;
}

type LoadResult = { src: string; status: 'loaded' | 'error' };

/**
 * A film poster in a fixed 2:3 box (no layout shift). While the image loads the box shows a
 * quiet placeholder, then the image fades in. Missing URL, failed load or generated-posters
 * mode: the GeneratedPoster takes its place, so the grid never shows a broken image.
 * Accessible name: "Poster for <title>".
 */
export function PosterImage({
  title,
  year,
  src,
  priority = false,
  forceGenerated = false,
  width = 300,
  height = 450,
  className,
  style,
}: PosterImageProps) {
  const posterMode = usePosterMode();
  // The result is remembered per URL, so a new `src` starts again from "loading".
  const [result, setResult] = useState<LoadResult | null>(null);
  const status = src && result?.src === src ? result.status : 'loading';
  const showGenerated = forceGenerated || posterMode.forceGenerated || !src || status === 'error';

  return (
    <div
      data-slot="poster"
      data-status={showGenerated ? 'generated' : status}
      className={cn(
        'relative aspect-[2/3] w-full overflow-hidden rounded-md bg-muted shadow-poster',
        className,
      )}
      style={style}
    >
      {showGenerated ? (
        <GeneratedPoster title={title} year={year} className="motion-fade-in" />
      ) : (
        <img
          // A cached image can finish before React attaches onLoad, so check on mount too.
          ref={(image) => {
            if (status === 'loading' && image?.complete && image.naturalWidth > 0) {
              setResult({ src, status: 'loaded' });
            }
          }}
          src={src}
          alt={`Poster for ${title}`}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          // Wikimedia serves the files; never tell it which page of ours is showing them.
          referrerPolicy="no-referrer"
          onLoad={() => setResult({ src, status: 'loaded' })}
          onError={() => setResult({ src, status: 'error' })}
          className={cn(
            'size-full object-cover motion-colors',
            status === 'loaded' ? 'opacity-100' : 'opacity-0',
          )}
        />
      )}
    </div>
  );
}
