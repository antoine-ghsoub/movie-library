import { useState } from 'react';
import { toast } from 'sonner';
import { describeApiError, type AdminUser } from '@/api';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useRevokeSessions, useUpdateUser } from '@/features/admin/queries';
import { ROLE_LABELS, ROLES, type Role } from '@/lib/roles';

/**
 * Why the server would refuse to change this account (403), when the client can know it: the
 * admin's own account and the shared demo accounts. The third refusal, "last active admin",
 * depends on accounts this page may not have loaded, so only the server's answer reports it.
 */
export function lockReason(user: AdminUser, ownId: number | undefined): string | null {
  if (user.id === ownId) return 'This is your account: another admin has to change it.';
  if (user.isDemo) return 'Shared demo account: its role and status cannot be changed.';
  return null;
}

const ARTICLES: Record<Role, string> = {
  member: 'a member',
  editor: 'an editor',
  admin: 'an admin',
};

/**
 * Shows a failed admin action. A 403 carries the server's own reason (own account, demo
 * account, last active admin), which describeApiError passes through as it is.
 */
function showFailure(title: string, error: unknown) {
  toast.error(title, { description: describeApiError(error) });
}

interface UserControlProps {
  user: AdminUser;
  /** Set when the server is known to refuse changes to this account. */
  locked: boolean;
  /** Id of the element that explains why the controls are locked. */
  lockReasonId?: string;
}

/** Role select plus a confirmed "Change role". The select alone changes nothing. */
export function RoleControl({ user, locked, lockReasonId }: UserControlProps) {
  const [draft, setDraft] = useState<Role | null>(null);
  const updateUser = useUpdateUser();
  const chosen = draft ?? user.role;

  async function changeRole() {
    try {
      await updateUser.mutateAsync({ id: user.id, changes: { role: chosen } });
    } catch (error) {
      showFailure('The role was not changed', error);
      throw error; // ConfirmDialog stays open when the action rejects.
    }
    setDraft(null);
    toast.success(`${user.displayName} is now ${ARTICLES[chosen]}`, {
      description: 'They were signed out and get the new rights when they sign in again.',
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={chosen} onValueChange={(role) => setDraft(role as Role)} disabled={locked}>
        <SelectTrigger
          size="sm"
          className="w-28"
          aria-label={`Role of ${user.displayName}`}
          aria-describedby={lockReasonId}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ROLES.map((role) => (
            <SelectItem key={role} value={role}>
              {ROLE_LABELS[role]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ConfirmDialog
        trigger={
          <Button size="sm" variant="outline" disabled={locked || chosen === user.role}>
            Change role<span className="sr-only">: {user.displayName}</span>
          </Button>
        }
        title={`Make ${user.displayName} ${ARTICLES[chosen]}?`}
        description={`${user.displayName} is signed out everywhere and gets the ${ROLE_LABELS[chosen].toLowerCase()} rights at the next sign-in.`}
        confirmLabel="Change role"
        onConfirm={changeRole}
      />
    </div>
  );
}

/** Disable or enable the account, and "Sign out everywhere"; each asks first. */
export function AccountActions({ user, locked, isOwn }: UserControlProps & { isOwn: boolean }) {
  const updateUser = useUpdateUser();
  const revokeSessions = useRevokeSessions();
  const disabled = user.disabledAt !== null;
  const name = user.displayName;

  async function toggleDisabled() {
    try {
      await updateUser.mutateAsync({ id: user.id, changes: { disabled: !disabled } });
    } catch (error) {
      showFailure(disabled ? 'The account was not enabled' : 'The account was not disabled', error);
      throw error;
    }
    toast.success(disabled ? `${name} can sign in again` : `${name} is disabled and signed out`);
  }

  async function signOutEverywhere() {
    try {
      await revokeSessions.mutateAsync(user.id);
    } catch (error) {
      showFailure('The sessions were not ended', error);
      throw error;
    }
    toast.success(`${name} is signed out everywhere`);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <ConfirmDialog
        trigger={
          <Button size="sm" variant="outline" disabled={locked}>
            {disabled ? 'Enable' : 'Disable'}
            <span className="sr-only">: {name}</span>
          </Button>
        }
        title={disabled ? `Enable ${name}’s account?` : `Disable ${name}’s account?`}
        description={
          disabled
            ? `${name} can sign in again with the same password.`
            : `${name} is signed out on every device and cannot sign in until an admin enables the account again.`
        }
        confirmLabel={disabled ? 'Enable account' : 'Disable account'}
        destructive={!disabled}
        onConfirm={toggleDisabled}
      />
      <ConfirmDialog
        trigger={
          <Button size="sm" variant="ghost">
            Sign out everywhere<span className="sr-only">: {name}</span>
          </Button>
        }
        title={`Sign ${name} out everywhere?`}
        description={
          isOwn
            ? 'Every session of your account ends, this one included: you will have to sign in again.'
            : `Every session of ${name} ends, on all devices. The account stays usable.`
        }
        confirmLabel="Sign out everywhere"
        onConfirm={signOutEverywhere}
      />
    </div>
  );
}
