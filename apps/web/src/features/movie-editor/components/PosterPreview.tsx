import { useFormContext, useWatch } from 'react-hook-form';
import { PosterImage } from '@/components/media/PosterImage';
import { isAllowedPosterUrl, type MovieFormValues } from '../schema';
import { useDebouncedValue } from '../use-debounced-value';

/**
 * Live preview of the poster as the film will show in the catalog. Only an address the API
 * would accept is loaded (other hosts are blocked by the Content-Security-Policy anyway), after
 * typing pauses; anything else, or an image that fails to load, shows the generated poster that
 * the catalog would also fall back to.
 */
export function PosterPreview() {
  const { control } = useFormContext<MovieFormValues>();
  const [title, year, posterUrl] = useWatch({ control, name: ['title', 'year', 'posterUrl'] });
  const url = useDebouncedValue(posterUrl.trim(), 400);
  const yearNumber = /^\d{4}$/.test(year.trim()) ? Number(year) : null;

  return (
    <figure className="grid gap-2">
      <PosterImage
        title={title.trim() || 'Untitled film'}
        year={yearNumber}
        src={isAllowedPosterUrl(url) ? url : null}
        priority
        className="max-w-48"
      />
      <figcaption className="text-sm text-muted-foreground">
        Preview as in the catalog. Without an image, or when it cannot be loaded, a generated poster
        stands in.
      </figcaption>
    </figure>
  );
}
