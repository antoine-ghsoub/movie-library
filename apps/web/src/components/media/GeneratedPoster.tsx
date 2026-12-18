import { PATTERN_BACKGROUNDS, pickPosterStyle } from '@/components/media/generated-poster-style';
import { cn } from '@/lib/utils';

interface GeneratedPosterProps {
  title: string;
  year?: number | null;
  className?: string;
}

/**
 * A designed stand-in for a missing or failed poster: a duotone card in the style of a printed
 * programme, with the title set in Fraunces. Colours and pattern come from a hash of the title.
 * Sizes follow its container (container query units), so it works from grid thumbnails up to
 * the detail page.
 */
export function GeneratedPoster({ title, year, className }: GeneratedPosterProps) {
  const { palette, pattern } = pickPosterStyle(title);

  return (
    <div
      role="img"
      aria-label={`Poster for ${title}`}
      data-palette={palette.name}
      data-pattern={pattern}
      className={cn('@container relative size-full overflow-hidden select-none', className)}
      style={{ backgroundColor: palette.background, color: palette.foreground }}
    >
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.13]"
        style={{ backgroundImage: PATTERN_BACKGROUNDS[pattern] }}
      />
      {/* Darken the lower half so the title always sits on a calm area. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(to bottom, transparent 30%, ${palette.background} 78%)`,
        }}
      />
      <div
        aria-hidden
        className="absolute inset-[5%] flex flex-col items-center border border-current/35 px-[7%] pt-[9%] pb-[7%] text-center"
      >
        <span className="h-px w-1/4 bg-current/60" />
        <span className="mt-auto line-clamp-5 font-display text-[clamp(0.8rem,12.5cqw,3rem)] leading-[1.04] font-semibold tracking-tight text-balance break-words hyphens-auto">
          {title}
        </span>
        {year != null && (
          <span className="tnum mt-[7%] text-[clamp(0.55rem,5.5cqw,1rem)] font-medium tracking-[0.3em] opacity-85">
            {year}
          </span>
        )}
      </div>
    </div>
  );
}
