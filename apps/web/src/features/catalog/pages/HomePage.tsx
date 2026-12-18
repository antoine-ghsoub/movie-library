import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Plus, Search, Sparkles } from 'lucide-react';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMeta } from '@/api/queries';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LiveRegion } from '@/components/feedback/LiveRegion';
import { PageHeading } from '@/components/layout/PageHeading';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AskAiPanel, type AskAiNotice } from '@/features/ai-search';
import { useSession } from '@/features/auth/session';
import { usePageTitle } from '@/lib/page-title';
import { useMediaQuery } from '@/lib/use-media-query';
import { describeAiFallback } from '../ai-notices';
import {
  catalogFacetsQueryOptions,
  flattenPages,
  movieListQueryOptions,
  personQueryOptions,
} from '../api';
import { ActiveFilters } from '../components/ActiveFilters';
import { CatalogNote, type CatalogNoteModel } from '../components/CatalogNote';
import { FilterPanel } from '../components/FilterPanel';
import { FilterSheet } from '../components/FilterSheet';
import { LoadMore } from '../components/LoadMore';
import { MovieGrid, MovieGridSkeleton } from '../components/MovieGrid';
import { SearchBox } from '../components/SearchBox';
import { SortSelect } from '../components/SortSelect';
import {
  countActiveFilters,
  DEFAULT_FILTERS,
  getFilterChips,
  serializeFilters,
  type CatalogFilters,
} from '../filters';
import { useCatalogFilters } from '../use-catalog-filters';

/** From here up the filters sit in a sidebar; below, in a sheet. Tailwind's `lg`. */
const WIDE_QUERY = '(min-width: 64rem)';

const countFormat = new Intl.NumberFormat('en');

function formatFilms(count: number): string {
  return `${countFormat.format(count)} ${count === 1 ? 'film' : 'films'}`;
}

/** "Loaded 24 more films, 48 of 500". */
function describeLoaded(added: number, loaded: number, total: number): string {
  return `Loaded ${countFormat.format(added)} more ${added === 1 ? 'film' : 'films'}, ${countFormat.format(loaded)} of ${countFormat.format(total)}`;
}

/** A note belongs to the filters it describes; any other change hides it. */
type PageNote = CatalogNoteModel & { search: string };

/**
 * The catalog: search, filters and sort in the URL, an infinitely loading grid of films, and
 * Ask AI for signed-in users. Returning from a film restores the list (React Query keeps its
 * pages) and the scroll position (ScrollRestoration in the root layout).
 */
export function HomePage() {
  usePageTitle('Browse');
  const { filters, search, setFilters } = useCatalogFilters();
  const { user, hasRole } = useSession();
  const { aiEnabled } = useMeta();
  const isWide = useMediaQuery(WIDE_QUERY);
  const filtersHeadingId = useId();
  const resultsHeadingId = useId();
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);

  const list = useInfiniteQuery(movieListQueryOptions(filters));
  const facets = useQuery(catalogFacetsQueryOptions);
  const person = useQuery(personQueryOptions(filters.person));

  const pages = list.data?.pages;
  const movies = useMemo(() => flattenPages(pages ?? []), [pages]);
  const total = pages?.at(-1)?.total;

  const [note, setNote] = useState<PageNote | null>(null);
  const visibleNote = note?.search === search ? note : null;

  // "Loaded 24 more films, …" for the current filters; forgotten as soon as they change.
  const [loadedMessage, setLoadedMessage] = useState<{ search: string; text: string } | null>(null);
  if (loadedMessage && loadedMessage.search !== search) setLoadedMessage(null);

  // One polite live region for the page: the result count when the filters change, then each
  // loaded page. (Errors announce themselves through ErrorState.)
  const countMessage =
    total === undefined ? '' : total === 0 ? 'No films match' : `${formatFilms(total)} found`;
  const liveMessage = loadedMessage?.text ?? countMessage;

  const chips = getFilterChips(filters, {
    genreName: (slug) => facets.data?.genres.find((genre) => genre.slug === slug)?.name,
    personName: (id) => (person.data?.id === id ? person.data.name : undefined),
  });
  const activeCount = countActiveFilters(filters);
  // "Clear all" removes the filters but keeps the search and the chosen order.
  const withoutFilters: CatalogFilters = { ...DEFAULT_FILTERS, q: filters.q, sort: filters.sort };

  const focusResults = useCallback(() => resultsHeadingRef.current?.focus(), []);

  const handleSearch = useCallback(
    (q: string) => setFilters({ ...filters, q }, { replace: true }),
    [filters, setFilters],
  );

  function handleAiFilters(next: CatalogFilters, explanation: string) {
    setFilters(next);
    setNote({ kind: 'ai', message: explanation, search: serializeFilters(next).toString() });
  }

  function handleAiFallback(query: string, notice: AskAiNotice, retryAfterSeconds?: number) {
    const next: CatalogFilters = { ...DEFAULT_FILTERS, q: query };
    setFilters(next);
    setNote({
      kind: 'fallback',
      message: describeAiFallback(query, notice, retryAfterSeconds),
      search: serializeFilters(next).toString(),
    });
  }

  async function handleLoadMore() {
    if (!list.hasNextPage || list.isFetchingNextPage) return;
    // cancelRefetch: false makes a second call while one is running a no-op.
    const result = await list.fetchNextPage({ cancelRefetch: false });
    const loadedPages = result.data?.pages;
    const newest = loadedPages?.at(-1);
    if (result.isFetchNextPageError || !loadedPages || !newest) return;
    setLoadedMessage({
      search,
      text: describeLoaded(newest.items.length, flattenPages(loadedPages).length, newest.total),
    });
  }

  function clearEverything() {
    setFilters({ ...DEFAULT_FILTERS, sort: filters.sort });
    focusResults();
  }

  const searchBox = <SearchBox value={filters.q} onSearch={handleSearch} />;

  return (
    <div className="grid gap-6 sm:gap-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="grid gap-2">
          <PageHeading>Browse the catalog</PageHeading>
          <p className="text-muted-foreground">
            Search by title, director or cast, then narrow it down.
          </p>
        </div>
        {hasRole('editor') && (
          <Button asChild variant="outline">
            <Link to="/movies/new">
              <Plus aria-hidden />
              Add film
            </Link>
          </Button>
        )}
      </div>

      {user && aiEnabled ? (
        <Tabs defaultValue="search" className="gap-3">
          <TabsList aria-label="Search mode">
            <TabsTrigger value="search">
              <Search aria-hidden />
              Search
            </TabsTrigger>
            <TabsTrigger value="ai">
              <Sparkles aria-hidden />
              Ask AI
            </TabsTrigger>
          </TabsList>
          <TabsContent value="search">{searchBox}</TabsContent>
          <TabsContent value="ai">
            <AskAiPanel onFilters={handleAiFilters} onFallback={handleAiFallback} />
          </TabsContent>
        </Tabs>
      ) : (
        searchBox
      )}

      <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        {isWide && (
          <section
            aria-labelledby={filtersHeadingId}
            className="sticky top-[calc(var(--header-height)+1.5rem)] max-h-[calc(100dvh-var(--header-height)-3rem)] overflow-y-auto pr-2 pb-2"
          >
            <h2 id={filtersHeadingId} className="mb-5 font-display text-xl font-semibold">
              Filters
            </h2>
            <FilterPanel filters={filters} onChange={setFilters} />
          </section>
        )}

        <section aria-labelledby={resultsHeadingId} className="grid min-w-0 content-start gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              ref={resultsHeadingRef}
              id={resultsHeadingId}
              tabIndex={-1}
              className="tnum rounded-sm font-display text-xl font-semibold"
            >
              {total === undefined ? 'Films' : formatFilms(total)}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {!isWide && (
                <FilterSheet
                  filters={filters}
                  onChange={setFilters}
                  activeCount={activeCount}
                  onClearAll={() => setFilters(withoutFilters)}
                  showResultsLabel={
                    total === undefined ? 'Show results' : `Show ${formatFilms(total)}`
                  }
                />
              )}
              <SortSelect filters={filters} onChange={(sort) => setFilters({ ...filters, sort })} />
            </div>
          </div>

          <ActiveFilters
            chips={chips}
            onChange={setFilters}
            cleared={withoutFilters}
            onEmptied={focusResults}
          />
          <CatalogNote
            note={visibleNote}
            onDismiss={() => {
              setNote(null);
              focusResults();
            }}
          />

          {list.isPending ? (
            <MovieGridSkeleton />
          ) : !list.data ? (
            <ErrorState
              title="Could not load the films"
              onRetry={() => void list.refetch()}
              isRetrying={list.isFetching}
            />
          ) : movies.length === 0 ? (
            <NoResults
              hasSearch={filters.q !== ''}
              hasFilters={activeCount > 0}
              onClear={clearEverything}
            />
          ) : (
            <>
              <MovieGrid movies={movies} showWatchlist={user !== null} />
              <LoadMore
                hasNextPage={list.hasNextPage}
                isFetchingNextPage={list.isFetchingNextPage}
                isError={list.isFetchNextPageError}
                onLoadMore={() => void handleLoadMore()}
                endMessage={`That’s all ${formatFilms(movies.length)}.`}
              />
            </>
          )}
        </section>
      </div>

      <LiveRegion message={liveMessage} />
    </div>
  );
}

function NoResults({
  hasSearch,
  hasFilters,
  onClear,
}: {
  hasSearch: boolean;
  hasFilters: boolean;
  onClear: () => void;
}) {
  if (!hasSearch && !hasFilters) {
    return <EmptyState headingLevel={3} title="No films yet" description="The catalog is empty." />;
  }
  const clearLabel =
    hasSearch && hasFilters
      ? 'Clear search and filters'
      : hasSearch
        ? 'Clear search'
        : 'Clear filters';
  return (
    <EmptyState
      headingLevel={3}
      title="No films match"
      description="Try fewer filters or other words."
      action={<Button onClick={onClear}>{clearLabel}</Button>}
    />
  );
}
