import { useInfiniteQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingRegion } from '@/components/feedback/LoadingRegion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { FilterSelect } from '@/features/admin/components/FilterSelect';
import { LoadMore } from '@/features/admin/components/LoadMore';
import { UsersList } from '@/features/admin/components/UsersList';
import {
  MAX_USER_SEARCH_LENGTH,
  readUserFilters,
  writeUserFilters,
  type UserFilters,
} from '@/features/admin/filters';
import { usersQueryOptions } from '@/features/admin/queries';
import { useSession } from '@/features/auth/session';
import { usePageTitle } from '@/lib/page-title';
import { ROLE_LABELS, ROLES, type Role } from '@/lib/roles';
import { useMediaQuery } from '@/lib/use-media-query';

/** Six columns with controls need this much room; narrower screens get one card per user. */
const TABLE_QUERY = '(min-width: 80rem)';

const ROLE_OPTIONS = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }));

function UserFiltersForm({
  filters,
  onChange,
}: {
  filters: UserFilters;
  onChange: (filters: UserFilters) => void;
}) {
  return (
    <form
      role="search"
      aria-label="Filter users"
      className="flex flex-wrap items-end gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const q = String(new FormData(event.currentTarget).get('q') ?? '').trim();
        onChange({ ...filters, q: q || undefined });
      }}
    >
      <div className="grid w-full gap-2 sm:w-72">
        <Label htmlFor="user-search">Name or e-mail address</Label>
        <Input
          id="user-search"
          name="q"
          type="search"
          maxLength={MAX_USER_SEARCH_LENGTH}
          // Follows the URL (Back, "Clear filters") by starting afresh when it changes.
          key={filters.q ?? ''}
          defaultValue={filters.q ?? ''}
        />
      </div>
      <Button type="submit" variant="secondary">
        <Search aria-hidden />
        Search
      </Button>
      <FilterSelect
        label="Role"
        value={filters.role}
        anyLabel="All roles"
        options={ROLE_OPTIONS}
        onChange={(role) => onChange({ ...filters, role: role as Role | undefined })}
      />
    </form>
  );
}

function UsersSkeleton() {
  return (
    <LoadingRegion label="Loading users…">
      <div className="grid gap-3">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-16 w-full" />
        ))}
      </div>
    </LoadingRegion>
  );
}

/**
 * /admin/users: every account, newest first, filtered by search text and role (both in the
 * URL). Admins change roles, disable or enable accounts and end sessions from here.
 */
export function AdminUsersPage() {
  usePageTitle('Users · Admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readUserFilters(searchParams);
  const users = useInfiniteQuery(usersQueryOptions(filters));
  const { user: self } = useSession();
  const wide = useMediaQuery(TABLE_QUERY);
  const hasFilters = filters.q !== undefined || filters.role !== undefined;

  // Each filter change is a history entry, so Back undoes it.
  const applyFilters = (next: UserFilters) => setSearchParams(writeUserFilters(next));
  const clearFilters = () => applyFilters({});

  const rows = users.data?.pages.flatMap((page) => page.items) ?? [];
  const total = users.data?.pages[0]?.total ?? 0;

  return (
    <section aria-labelledby="users-heading" className="grid gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="users-heading" className="font-display text-2xl font-semibold tracking-tight">
          Users
        </h2>
        {hasFilters && (
          <Button variant="link" className="h-auto px-0" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>
      <UserFiltersForm filters={filters} onChange={applyFilters} />

      {users.isPending ? (
        <UsersSkeleton />
      ) : users.isError && !users.data ? (
        <ErrorState
          title="Could not load the users"
          onRetry={() => void users.refetch()}
          isRetrying={users.isFetching}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Users}
          headingLevel={3}
          title={hasFilters ? 'No users match these filters' : 'No users yet'}
          action={hasFilters && <Button onClick={clearFilters}>Clear filters</Button>}
        />
      ) : (
        <div
          className="grid gap-4 motion-safe:transition-opacity data-[stale=true]:opacity-60"
          data-stale={users.isPlaceholderData}
          aria-busy={users.isPlaceholderData}
        >
          <UsersList users={rows} ownId={self?.id} layout={wide ? 'table' : 'cards'} />
          <LoadMore
            shown={rows.length}
            total={total}
            noun={{ one: 'user', other: 'users' }}
            hasNextPage={users.hasNextPage}
            isFetchingNextPage={users.isFetchingNextPage}
            isFetchNextPageError={users.isFetchNextPageError}
            fetchNextPage={() => users.fetchNextPage()}
          />
        </div>
      )}
    </section>
  );
}
