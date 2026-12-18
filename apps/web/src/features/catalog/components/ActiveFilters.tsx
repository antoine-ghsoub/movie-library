import { useEffect, useRef } from 'react';
import { FilterChip } from '@/components/chips/FilterChip';
import { Button } from '@/components/ui/button';
import type { CatalogFilters, FilterChipModel } from '../filters';

interface ActiveFiltersProps {
  chips: FilterChipModel[];
  onChange: (filters: CatalogFilters) => void;
  /** Filters without any chip (search and sort kept), for "Clear all". */
  cleared: CatalogFilters;
  /** Where focus goes when the last chip disappears. */
  onEmptied: () => void;
}

/**
 * The active filters as removable chips, plus "Clear all". A removed chip takes keyboard focus
 * with it, so focus moves to the chip that took its place (or the one before); when none is
 * left, the page decides where it goes.
 */
export function ActiveFilters({ chips, onChange, cleared, onEmptied }: ActiveFiltersProps) {
  const listRef = useRef<HTMLUListElement>(null);
  // Index of the chip that should have focus once the URL (and so the chip list) has changed.
  const focusIndex = useRef<number | null>(null);
  const chipIds = chips.map((chip) => chip.id).join(' ');

  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [];
    const target = buttons[Math.min(index, buttons.length - 1)];
    if (target) target.focus();
    else onEmptied();
  }, [chipIds, onEmptied]);

  // Stays mounted while empty, so the effect above still runs after "Clear all".
  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul ref={listRef} aria-label="Active filters" className="flex flex-wrap gap-2">
        {chips.map((chip, index) => (
          <li key={chip.id}>
            <FilterChip
              label={chip.label}
              onRemove={() => {
                focusIndex.current = index;
                onChange(chip.without);
              }}
            />
          </li>
        ))}
      </ul>
      <Button
        variant="link"
        size="sm"
        onClick={() => {
          focusIndex.current = 0;
          onChange(cleared);
        }}
      >
        Clear all
      </Button>
    </div>
  );
}
