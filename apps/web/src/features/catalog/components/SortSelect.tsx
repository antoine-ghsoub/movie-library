import { useId } from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  effectiveSort,
  SORT_LABELS,
  SORT_OPTIONS,
  sortOptionsFor,
  type CatalogFilters,
  type SortOption,
} from '../filters';

function isSortOption(value: string): value is SortOption {
  return (SORT_OPTIONS as readonly string[]).includes(value);
}

interface SortSelectProps {
  filters: Pick<CatalogFilters, 'q' | 'sort'>;
  onChange: (sort: SortOption) => void;
}

/** The order of the results; "Best match" is offered only while searching. */
export function SortSelect({ filters, onChange }: SortSelectProps) {
  const id = useId();

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="font-normal text-muted-foreground">
        Sort
      </Label>
      <Select
        value={effectiveSort(filters)}
        onValueChange={(value) => {
          if (isSortOption(value)) onChange(value);
        }}
      >
        <SelectTrigger id={id} className="min-w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {sortOptionsFor(filters.q).map((sort) => (
            <SelectItem key={sort} value={sort}>
              {SORT_LABELS[sort]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
