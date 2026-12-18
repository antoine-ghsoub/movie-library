import { describe, expect, it } from 'vitest';
import {
  checkUserUpdate,
  type UserUpdateRefusal,
  type UserUpdateRequest,
  type UserUpdateTarget,
} from './user-update-policy.js';

const ACTOR_ID = 1;
const TARGET_ID = 2;

const member: UserUpdateTarget = { id: TARGET_ID, role: 'member', isDemo: false, disabled: false };
const editor: UserUpdateTarget = { ...member, role: 'editor' };
const admin: UserUpdateTarget = { ...member, role: 'admin' };
const disabledAdmin: UserUpdateTarget = { ...admin, disabled: true };
const demoMember: UserUpdateTarget = { ...member, isDemo: true };
const self: UserUpdateTarget = { ...admin, id: ACTOR_ID };

describe('checkUserUpdate', () => {
  it.each<[string, UserUpdateTarget, UserUpdateRequest, number, UserUpdateRefusal | null]>([
    // Ordinary changes.
    ['promote a member to editor', member, { role: 'editor' }, 1, null],
    ['promote an editor to admin', editor, { role: 'admin' }, 1, null],
    ['demote an editor', editor, { role: 'member' }, 1, null],
    ['disable a member', member, { disabled: true }, 1, null],
    ['enable a member', { ...member, disabled: true }, { disabled: false }, 1, null],
    ['change role and disable together', editor, { role: 'member', disabled: true }, 1, null],
    ['an empty request', self, {}, 1, null],

    // Rule 1: own account.
    ['change own role', self, { role: 'editor' }, 2, 'own_account'],
    ['disable self', self, { disabled: true }, 2, 'own_account'],
    ['restate own role', self, { role: 'admin' }, 2, 'own_account'],
    ['enable self', self, { disabled: false }, 2, 'own_account'],

    // Rule 2: demo accounts.
    ['promote a demo account', demoMember, { role: 'editor' }, 1, 'demo_account'],
    ['disable a demo account', demoMember, { disabled: true }, 1, 'demo_account'],
    ['enable a demo account', demoMember, { disabled: false }, 1, 'demo_account'],
    ['demote a demo admin', { ...admin, isDemo: true }, { role: 'member' }, 3, 'demo_account'],

    // Rule 3: the last active admin.
    ['demote another admin', admin, { role: 'editor' }, 2, null],
    ['disable another admin', admin, { disabled: true }, 2, null],
    ['demote the last active admin', admin, { role: 'member' }, 1, 'last_admin'],
    ['disable the last active admin', admin, { disabled: true }, 1, 'last_admin'],
    ['keep the last admin an admin', admin, { role: 'admin' }, 1, null],
    ['enable the last admin', admin, { disabled: false }, 1, null],
    ['demote a disabled admin', disabledAdmin, { role: 'member' }, 1, null],
  ])('%s', (_name, target, request, activeAdmins, expected) => {
    expect(checkUserUpdate(ACTOR_ID, target, request, activeAdmins)).toBe(expected);
  });

  it('checks the own account before the other rules', () => {
    const demoSelf = { ...self, isDemo: true };

    expect(checkUserUpdate(ACTOR_ID, demoSelf, { role: 'member' }, 1)).toBe('own_account');
  });
});
