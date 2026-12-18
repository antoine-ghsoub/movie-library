import type { Role } from '../../common/domain.js';

/** The facts about the target account that the rules need. */
export interface UserUpdateTarget {
  id: number;
  role: Role;
  isDemo: boolean;
  disabled: boolean;
}

/** What the admin asked for (`PATCH /admin/users/:id`); absent fields stay as they are. */
export interface UserUpdateRequest {
  role?: Role;
  disabled?: boolean;
}

export type UserUpdateRefusal = 'own_account' | 'demo_account' | 'last_admin';

/** Problem `detail` for each refusal (403). */
export const USER_UPDATE_REFUSAL_DETAILS: Record<UserUpdateRefusal, string> = {
  own_account: 'You cannot change your own role or disable your own account.',
  demo_account: 'Demo accounts are shared and cannot be changed.',
  last_admin: 'This is the last active admin. Make another user an admin first.',
};

/**
 * Whether the admin `actorId` may apply `request` to `target`: null when allowed, otherwise the
 * first rule that refuses it. Rules apply to the fields the request names, even when a value
 * equals the current one, so the answer does not depend on the target's current state:
 *
 * 1. An admin cannot change their own role or disable themself (no accidental self-lock-out).
 * 2. Demo accounts cannot be changed: their credentials are public and shared.
 * 3. The last active admin (role admin, not disabled) cannot be demoted or disabled.
 *    `activeAdmins` counts the target too. An admin calling this is active, so rule 3 can only
 *    trigger when the caller was demoted after their request passed the role check.
 *
 * Pure: the caller loads the facts in the same transaction that applies the change.
 */
export function checkUserUpdate(
  actorId: number,
  target: UserUpdateTarget,
  request: UserUpdateRequest,
  activeAdmins: number,
): UserUpdateRefusal | null {
  if (request.role === undefined && request.disabled === undefined) {
    return null;
  }
  if (target.id === actorId) {
    return 'own_account';
  }
  if (target.isDemo) {
    return 'demo_account';
  }
  const targetIsActiveAdmin = target.role === 'admin' && !target.disabled;
  const removesAdmin =
    (request.role !== undefined && request.role !== 'admin') || request.disabled === true;
  if (targetIsActiveAdmin && removesAdmin && activeAdmins <= 1) {
    return 'last_admin';
  }
  return null;
}
