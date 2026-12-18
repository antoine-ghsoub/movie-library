import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import type { CatalogFacets, GenreSlug } from '@/api/types';
import { ErrorState } from '@/components/feedback/ErrorState';
import { SkeletonText } from '@/components/feedback/LoadingRegion';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { catalogFacetsQueryOptions } from '../api';
import { RUNTIME_RANGE, YEAR_RANGE, type CatalogFilters } from '../filters';
import { RangeFilter } from './RangeFilter';

/** Radix Select items cannot have an empty value; this one stands for "no filter". */
const ANY = 'any';

/** Thresholds offered for the minimum rating (0 to 10). */
const RATING_STEPS = [5, 6, 7, 8, 9] as const;

const countFormat = new Intl.NumberFormat('en');

interface FilterPanelProps {
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
}

/**
 * Every filter control, applied as soon as it changes. The same panel sits in the sidebar on
 * wide screens and in a sheet on narrow ones; only one is mounted at a time.
 */
export function FilterPanel({ filters, onChange }: FilterPanelProps) {
  const facets = useQuery(catalogFacetsQueryOptions);

  return (
    <div className="grid gap-7">
      <GenreFilter
        facets={facets.data}
        isPending={facets.isPending}
        isError={facets.isError}
        onRetry={() => void facets.refetch()}
        selected={filters.genre}
        onChange={(genre) => onChange({ ...filters, genre })}
      />
      <RangeFilter
        legend="Release year"
        labels={['From', 'To']}
        srSuffix="year"
        from={filters.yearFrom}
        to={filters.yearTo}
        bounds={YEAR_RANGE}
        placeholders={[facets.data?.years.min, facets.data?.years.max]}
        onChange={(yearFrom, yearTo) => onChange({ ...filters, yearFrom, yearTo })}
      />
      <RangeFilter
        legend="Runtime in minutes"
        labels={['Min', 'Max']}
        srSuffix="runtime"
        from={filters.runtimeMin}
        to={filters.runtimeMax}
        bounds={RUNTIME_RANGE}
        placeholders={[facets.data?.runtime.min, facets.data?.runtime.max]}
        onChange={(runtimeMin, runtimeMax) => onChange({ ...filters, runtimeMin, runtimeMax })}
      />
      <RatingFilter
        value={filters.minRating}
        onChange={(minRating) => onChange({ ...filters, minRating })}
      />
      <LanguageFilter
        facets={facets.data}
        value={filters.language}
        onChange={(language) => onChange({ ...filters, language })}
      />
    </div>
  );
}

interface GenreFilterProps {
  facets: CatalogFacets | undefined;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  selected: GenreSlug[];
  onChange: (genre: GenreSlug[]) => void;
}

/** Several genres can be ticked; a film must have all of them. */
function GenreFilter({
  facets,
  isPending,
  isError,
  onRetry,
  selected,
  onChange,
}: GenreFilterProps) {
  const id = useId();

  function toggle(slug: GenreSlug, checked: boolean) {
    // filters.ts puts genres in a fixed order, so appending is enough.
    onChange(checked ? [...selected, slug] : selected.filter((other) => other !== slug));
  }

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold">Genre</legend>
      {isPending && <SkeletonText lines={6} />}
      {isError && (
        <ErrorState
          size="inline"
          title="Genres could not be loaded"
          description={null}
          onRetry={onRetry}
        />
      )}
      {facets && (
        <ul className="grid gap-1">
          {facets.genres.map((genre) => {
            const checkboxId = `${id}-${genre.slug}`;
            return (
              <li key={genre.slug} className="flex min-h-8 items-center gap-2.5">
                <Checkbox
                  id={checkboxId}
                  checked={selected.includes(genre.slug)}
                  onCheckedChange={(checked) => toggle(genre.slug, checked === true)}
                />
                <Label htmlFor={checkboxId} className="font-normal">
                  {genre.name}{' '}
                  <span className="tnum text-muted-foreground">
                    ({countFormat.format(genre.count)})
                  </span>
                </Label>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

function ratingLabel(value: number): string {
  return `${value} or higher`;
}

function RatingFilter({
  value,
  onChange,
}: {
  value: number | undefined;
  onChange: (minRating: number | undefined) => void;
}) {
  const id = useId();
  // A shared link may carry a threshold that is not offered, e.g. 6.5: list it too.
  const steps: number[] =
    value === undefined || RATING_STEPS.some((step) => step === value)
      ? [...RATING_STEPS]
      : [...RATING_STEPS, value].sort((a, b) => a - b);

  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="font-semibold">
        Minimum rating
      </Label>
      <Select
        value={value === undefined ? ANY : String(value)}
        onValueChange={(next) => onChange(next === ANY ? undefined : Number(next))}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any rating</SelectItem>
          {steps.map((step) => (
            <SelectItem key={step} value={String(step)}>
              {ratingLabel(step)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function LanguageFilter({
  facets,
  value,
  onChange,
}: {
  facets: CatalogFacets | undefined;
  value: string | undefined;
  onChange: (language: string | undefined) => void;
}) {
  const id = useId();
  const languages = facets?.languages ?? [];
  // Keep a language from the URL selectable before the facets arrive or if it is not listed.
  const listed = value === undefined || languages.some((language) => language.value === value);

  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="font-semibold">
        Language
      </Label>
      <Select
        value={value ?? ANY}
        onValueChange={(next) => onChange(next === ANY ? undefined : next)}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any language</SelectItem>
          {!listed && <SelectItem value={value}>{value}</SelectItem>}
          {languages.map((language) => (
            <SelectItem key={language.value} value={language.value}>
              {language.value}{' '}
              <span className="tnum text-muted-foreground">
                ({countFormat.format(language.count)})
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
