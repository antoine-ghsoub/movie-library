import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { keepFirstPageOnly } from './api';
import { parseFilters, serializeFilters, type CatalogFilters } from './filters';

export interface SetFiltersOptions {
  /**
   * Replace the current history entry instead of adding one. Typing in the search box replaces;
   * every other change pushes, so Back undoes one filter at a time.
   */
  replace?: boolean;
}

export interface CatalogFiltersState {
  /** The filters in the URL; unknown or invalid parameters are already dropped. */
  filters: CatalogFilters;
  /** `serializeFilters(filters).toString()`: equal for equal filters. */
  search: string;
  setFilters: (next: CatalogFilters, options?: SetFiltersOptions) => void;
}

/** Catalog filters as URL state (see filters.ts for the parameter rules). */
export function useCatalogFilters(): CatalogFiltersState {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const rawSearch = searchParams.toString();
  const filters = useMemo(() => parseFilters(rawSearch), [rawSearch]);
  const search = useMemo(() => serializeFilters(filters).toString(), [filters]);

  const setFilters = useCallback(
    (next: CatalogFilters, { replace = false }: SetFiltersOptions = {}) => {
      const params = serializeFilters(next);
      // The same filters again: no history entry, no scroll back to the top.
      if (params.toString() === search) return;
      keepFirstPageOnly(queryClient, next);
      setSearchParams(params, { replace });
    },
    [queryClient, search, setSearchParams],
  );

  return { filters, search, setFilters };
}
