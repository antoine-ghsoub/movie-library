import { useInfiniteQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ACTION_LABELS, ENTITY_LABELS } from '@/features/admin/audit-labels';
import { AuditEntryItem } from '@/features/admin/components/AuditEntryItem';
import { FilterSelect } from '@/features/admin/components/FilterSelect';
import { LoadMore } from '@/features/admin/components/LoadMore';
import {
  parseActorId,
  readAuditFilters,
  writeAuditFilters,
  type AuditFilters,
} from '@/features/admin/filters';
import { auditQueryOptions } from '@/features/admin/queries';
import { usePageTitle } from '@/lib/page-title';

const ACTION_OPTIONS = Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label }));
const ENTITY_OPTIONS = Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label }));

function ActorFilter({
  actor,
  onChange,
}: {
  actor: number | undefined;
  onChange: (actor: number | undefined) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label="Filter by actor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const raw = String(new FormData(event.currentTarget).get('actor') ?? '').trim();
        const id = parseActorId(raw);
        if (raw !== '' && id === null) {
          setError('Enter a user id: a whole number from 1.');
          return;
        }
        setError(null);
        onChange(id ?? undefined);
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="audit-actor">Actor (user id)</Label>
        <Input
          id="audit-actor"
          name="actor"
          inputMode="numeric"
          className="w-36"
          key={actor ?? ''}
          defaultValue={actor ?? ''}
          aria-invalid={error !== null}
          aria-describedby={error ? 'audit-actor-error' : undefined}
        />
      </div>
      <Button type="submit" variant="secondary">
        Apply
      </Button>
      {error && (
        <p id="audit-actor-error" className="w-full text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function AuditSkeleton() {
  return (
    <LoadingRegion label="Loading the audit log…">
      <div className="grid gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full" />
        ))}
      </div>
    </LoadingRegion>
  );
}

/**
 * /admin/audit: every audited change, newest first (the server keeps the latest 5,000), with
 * filters for action, entity type and actor in the URL.
 */
export function AdminAuditPage() {
  usePageTitle('Audit log · Admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readAuditFilters(searchParams);
  const audit = useInfiniteQuery(auditQueryOptions(filters));
  const hasFilters =
    filters.action !== undefined || filters.entityType !== undefined || filters.actor !== undefined;

  const applyFilters = (next: AuditFilters) => setSearchParams(writeAuditFilters(next));
  const clearFilters = () => applyFilters({});

  const entries = audit.data?.pages.flatMap((page) => page.items) ?? [];
  const total = audit.data?.pages[0]?.total ?? 0;

  return (
    <section aria-labelledby="audit-heading" className="grid gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="audit-heading" className="font-display text-2xl font-semibold tracking-tight">
          Audit log
        </h2>
        {hasFilters && (
          <Button variant="link" className="h-auto px-0" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      <div
        role="search"
        aria-label="Filter the audit log"
        className="flex flex-wrap items-end gap-4"
      >
        <FilterSelect
          label="Action"
          value={filters.action}
          anyLabel="All actions"
          options={ACTION_OPTIONS}
          onChange={(action) => applyFilters({ ...filters, action })}
        />
        <FilterSelect
          label="Entity"
          value={filters.entityType}
          anyLabel="All entities"
          options={ENTITY_OPTIONS}
          onChange={(entityType) => applyFilters({ ...filters, entityType })}
        />
        <ActorFilter
          actor={filters.actor}
          onChange={(actor) => applyFilters({ ...filters, actor })}
        />
      </div>

      {audit.isPending ? (
        <AuditSkeleton />
      ) : audit.isError && !audit.data ? (
        <ErrorState
          title="Could not load the audit log"
          onRetry={() => void audit.refetch()}
          isRetrying={audit.isFetching}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          headingLevel={3}
          title={hasFilters ? 'No entries match these filters' : 'Nothing has been audited yet'}
          action={hasFilters && <Button onClick={clearFilters}>Clear filters</Button>}
        />
      ) : (
        <div
          className="grid gap-4 motion-safe:transition-opacity data-[stale=true]:opacity-60"
          data-stale={audit.isPlaceholderData}
          aria-busy={audit.isPlaceholderData}
        >
          <ol aria-label="Audit entries, newest first" className="grid gap-3">
            {entries.map((entry) => (
              <li key={entry.id}>
                <AuditEntryItem entry={entry} filters={filters} />
              </li>
            ))}
          </ol>
          <LoadMore
            shown={entries.length}
            total={total}
            noun={{ one: 'entry', other: 'entries' }}
            hasNextPage={audit.hasNextPage}
            isFetchingNextPage={audit.isFetchingNextPage}
            isFetchNextPageError={audit.isFetchNextPageError}
            fetchNextPage={() => audit.fetchNextPage()}
          />
        </div>
      )}
    </section>
  );
}
