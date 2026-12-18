import type { Role } from '@/lib/roles';

/** What each role can do, in one line: next to the demo sign-in buttons and on the account page. */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  member: 'Browse the catalog, keep a watchlist, rate and review films.',
  editor: 'Everything a member can do, plus add and edit films and moderate reviews.',
  admin:
    'Everything an editor can do, plus manage accounts, read the audit log and see server stats.',
};
