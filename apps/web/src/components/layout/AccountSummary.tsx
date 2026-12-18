import { Badge } from '@/components/ui/badge';
import type { SessionUser } from '@/features/auth/session';
import { ROLE_LABELS } from '@/lib/roles';

/** "Ada Lovelace" -> "AL", "Ada" -> "A", "Ada King Lovelace" -> "AL". */
export function initials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('');
  return (letters.length > 2 ? `${letters[0]}${letters.at(-1)}` : letters).toUpperCase();
}

/** Name, email and role of the signed-in user, for the user menu and the mobile menu. */
export function AccountSummary({ user }: { user: SessionUser }) {
  return (
    <span className="grid min-w-0 gap-1">
      <span className="truncate font-medium">{user.displayName}</span>
      <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
      <span className="mt-1 flex items-center gap-2">
        <Badge variant="ticket">{ROLE_LABELS[user.role]}</Badge>
        {user.isDemo && (
          <span className="text-xs font-normal text-muted-foreground">Demo account</span>
        )}
      </span>
    </span>
  );
}
