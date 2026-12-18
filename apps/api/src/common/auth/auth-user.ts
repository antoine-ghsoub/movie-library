import type { Role } from '../domain.js';

/** The signed-in user as SessionGuard attaches it to the request. Read fresh on every request. */
export interface AuthUser {
  id: number;
  email: string;
  displayName: string;
  role: Role;
  isDemo: boolean;
}

const ROLE_RANK: Record<Role, number> = { member: 1, editor: 2, admin: 3 };

/** True when `role` is `minimum` or ranks above it (member < editor < admin). */
export function hasRole(role: Role, minimum: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
