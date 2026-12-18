import { useQuery } from '@tanstack/react-query';
import { useController, useFormContext } from 'react-hook-form';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { genresQueryOptions } from '../api';
import { fieldId, firstErrorMessage } from '../form-errors';
import { MOVIE_LIMITS, sortGenres, type MovieFormValues } from '../schema';

const DESCRIPTION_ID = 'movie-genreSlugs-description';
const ERROR_ID = 'movie-genreSlugs-error';

/** The film's genres as a group of checkboxes, from GET /genres. */
export function GenreField() {
  const { control } = useFormContext<MovieFormValues>();
  const { field, fieldState } = useController({ control, name: 'genreSlugs' });
  const genres = useQuery(genresQueryOptions);
  const error = firstErrorMessage(fieldState.error);
  const chosen = new Set(field.value);

  return (
    <fieldset
      id={fieldId('genreSlugs')}
      // Focusable from the error summary only; Tab goes straight to the checkboxes.
      tabIndex={-1}
      aria-describedby={error ? `${DESCRIPTION_ID} ${ERROR_ID}` : DESCRIPTION_ID}
      // Validate when focus leaves the group, not when it moves between two checkboxes.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) field.onBlur();
      }}
      className="grid gap-3"
    >
      <legend className="mb-2 text-sm font-medium">Genres</legend>
      <p id={DESCRIPTION_ID} className="-mt-1 text-sm text-muted-foreground">
        Choose up to {MOVIE_LIMITS.genresMax}.
      </p>

      {genres.isPending ? (
        <LoadingRegion label="Loading genres…">
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-24 rounded-full" />
            ))}
          </div>
        </LoadingRegion>
      ) : genres.isError ? (
        <ErrorState
          size="inline"
          title="The genres could not load"
          description="Check your connection and try again."
          onRetry={() => void genres.refetch()}
          isRetrying={genres.isFetching}
        />
      ) : (
        <ul className="flex flex-wrap gap-2">
          {genres.data.items.map((genre, index) => {
            const id = `movie-genre-${genre.slug}`;
            const checked = chosen.has(genre.slug);
            return (
              <li key={genre.slug}>
                <div
                  className={cn(
                    'flex h-9 items-center gap-2 rounded-full border border-input px-3 motion-colors',
                    checked && 'border-primary bg-highlight',
                  )}
                >
                  <Checkbox
                    id={id}
                    // Lets a server error on this field move focus to the group.
                    ref={index === 0 ? field.ref : undefined}
                    checked={checked}
                    aria-invalid={error ? true : undefined}
                    onCheckedChange={(next) => {
                      const others = field.value.filter((slug) => slug !== genre.slug);
                      field.onChange(sortGenres(next === true ? [...others, genre.slug] : others));
                    }}
                  />
                  <Label htmlFor={id} className="cursor-pointer py-2 font-normal">
                    {genre.name}
                  </Label>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p id={ERROR_ID} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
