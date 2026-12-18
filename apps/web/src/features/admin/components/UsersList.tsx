import { Lock } from 'lucide-react';
import type { AdminUser } from '@/api';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DateTime } from '@/features/admin/components/DateTime';
import { AccountActions, lockReason, RoleControl } from '@/features/admin/components/UserActions';
import { formatDateTime } from '@/features/admin/format';

interface UsersListProps {
  users: AdminUser[];
  /** The signed-in admin, whose own row is locked. */
  ownId: number | undefined;
  /** Table on wide screens; stacked cards below, so nothing scrolls sideways. */
  layout: 'table' | 'cards';
}

function NameBadges({ user, isOwn }: { user: AdminUser; isOwn: boolean }) {
  return (
    <>
      {isOwn && <Badge variant="outline">You</Badge>}
      {user.isDemo && <Badge variant="secondary">Demo</Badge>}
    </>
  );
}

function Status({ user }: { user: AdminUser }) {
  if (user.disabledAt === null) return <span>Active</span>;
  return (
    <span className="grid gap-0.5">
      <Badge variant="destructive">Disabled</Badge>
      <span className="text-xs text-muted-foreground">since {formatDateTime(user.disabledAt)}</span>
    </span>
  );
}

function LastSeen({ user }: { user: AdminUser }) {
  return user.lastSeenAt ? <DateTime value={user.lastSeenAt} /> : <span>Never</span>;
}

function LockNote({ id, reason }: { id: string; reason: string }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <Lock className="mt-px size-3.5 shrink-0" aria-hidden />
      {reason}
    </p>
  );
}

function rowFacts(user: AdminUser, ownId: number | undefined) {
  const isOwn = user.id === ownId;
  const reason = lockReason(user, ownId);
  const lockReasonId = reason ? `user-${user.id}-lock` : undefined;
  return { isOwn, reason, lockReasonId, locked: reason !== null };
}

/** The admin user list, with each account's controls. */
export function UsersList({ users, ownId, layout }: UsersListProps) {
  if (layout === 'cards') {
    return (
      <ul aria-label="Users" className="grid gap-4">
        {users.map((user) => {
          const { isOwn, reason, lockReasonId, locked } = rowFacts(user, ownId);
          return (
            <li key={user.id}>
              <article
                aria-labelledby={`user-${user.id}-name`}
                className="grid gap-4 rounded-xl border border-border bg-card p-4"
              >
                <header className="grid gap-1">
                  <h3
                    id={`user-${user.id}-name`}
                    className="flex flex-wrap items-center gap-2 font-semibold break-words"
                  >
                    {user.displayName}
                    <NameBadges user={user} isOwn={isOwn} />
                  </h3>
                  <p className="text-sm break-all text-muted-foreground">{user.email}</p>
                </header>
                <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 text-sm">
                  <dt className="text-muted-foreground">Role</dt>
                  <dd>
                    <RoleControl user={user} locked={locked} lockReasonId={lockReasonId} />
                  </dd>
                  <dt className="text-muted-foreground">Status</dt>
                  <dd>
                    <Status user={user} />
                  </dd>
                  <dt className="text-muted-foreground">Last seen</dt>
                  <dd>
                    <LastSeen user={user} />
                  </dd>
                </dl>
                <div className="grid gap-2">
                  <AccountActions user={user} locked={locked} isOwn={isOwn} />
                  {reason && lockReasonId && <LockNote id={lockReasonId} reason={reason} />}
                </div>
              </article>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Table>
      <TableCaption className="sr-only">Users, newest first</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Name</TableHead>
          <TableHead scope="col">E-mail address</TableHead>
          <TableHead scope="col">Role</TableHead>
          <TableHead scope="col">Status</TableHead>
          <TableHead scope="col">Last seen</TableHead>
          <TableHead scope="col">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => {
          const { isOwn, reason, lockReasonId, locked } = rowFacts(user, ownId);
          return (
            <TableRow key={user.id} className="align-top">
              {/* The name heads its row, so screen readers announce it with every cell. */}
              <th scope="row" className="px-3 py-2.5 text-left font-medium break-words">
                <span className="flex flex-wrap items-center gap-2">
                  {user.displayName}
                  <NameBadges user={user} isOwn={isOwn} />
                </span>
              </th>
              <TableCell className="break-all">{user.email}</TableCell>
              <TableCell>
                <RoleControl user={user} locked={locked} lockReasonId={lockReasonId} />
              </TableCell>
              <TableCell>
                <Status user={user} />
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <LastSeen user={user} />
              </TableCell>
              <TableCell>
                <div className="grid gap-2">
                  <AccountActions user={user} locked={locked} isOwn={isOwn} />
                  {reason && lockReasonId && <LockNote id={lockReasonId} reason={reason} />}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
