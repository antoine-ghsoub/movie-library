import { SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { CatalogFilters } from '../filters';
import { FilterPanel } from './FilterPanel';

interface FilterSheetProps {
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
  activeCount: number;
  onClearAll: () => void;
  /** "Show 12 films", or "Show results" while the count is not known. */
  showResultsLabel: string;
}

/** Narrow screens: the filter panel in a sheet, opened by "Filters (n)". */
export function FilterSheet({
  filters,
  onChange,
  activeCount,
  onClearAll,
  showResultsLabel,
}: FilterSheetProps) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">
          <SlidersHorizontal aria-hidden />
          Filters
          {activeCount > 0 && (
            // The space is its own text node, so the name reads "Filters (2)".
            <>
              {' '}
              <span className="-ml-1 tnum">({activeCount})</span>
            </>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="gap-0">
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>The results update as you choose.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          <FilterPanel filters={filters} onChange={onChange} />
        </div>
        <SheetFooter className="sticky bottom-0 border-t border-border bg-popover">
          <SheetClose asChild>
            <Button>{showResultsLabel}</Button>
          </SheetClose>
          {activeCount > 0 && (
            <Button variant="ghost" onClick={onClearAll}>
              Clear all filters
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
