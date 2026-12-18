/**
 * The three roles, from least to most privileged. Each role includes everything the roles
 * before it can do: an admin is also an editor and a member.
 */
export const ROLES = ['member', 'editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  member: 'Member',
  editor: 'Editor',
  admin: 'Admin',
};

/** True when `role` is `minRole` or a more privileged one. Anonymous (null) is never enough. */
export function roleAtLeast(role: Role | null, minRole: Role): boolean {
  if (role === null) return false;
  return ROLES.indexOf(role) >= ROLES.indexOf(minRole);
}

/** "editors and admins", "admins": who can open something that needs `minRole`. */
export function describeRolesAllowed(minRole: Role): string {
  const allowed = ROLES.slice(ROLES.indexOf(minRole)).map((role) => `${role}s`);
  if (allowed.length === 1) return allowed[0] ?? '';
  return `${allowed.slice(0, -1).join(', ')} and ${allowed.at(-1)}`;
}
