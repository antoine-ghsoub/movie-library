// Accounts the seeder creates. Every one of them has `is_demo` set.
//
// The member and editor passwords are public on purpose: the login page offers them as one-click
// demo sign-ins (through GET /meta) and the README lists them. There is deliberately no admin
// password in the code: SeedService takes it from ADMIN_PASSWORD, or generates one on first start.
import type { Role } from '../common/domain.js';

export const DEMO_MEMBER_EMAIL = 'member@demo.local';
export const DEMO_MEMBER_PASSWORD = 'demo-member-2026';

export const DEMO_EDITOR_EMAIL = 'editor@demo.local';
export const DEMO_EDITOR_PASSWORD = 'demo-editor-2026';

export const DEMO_ADMIN_EMAIL = 'admin@demo.local';
export const DEMO_ADMIN_DISPLAY_NAME = 'Demo Admin';

/** Length of the admin password generated when ADMIN_PASSWORD is not set. */
export const GENERATED_ADMIN_PASSWORD_LENGTH = 24;

export interface PublicDemoAccount {
  role: Role;
  email: string;
  displayName: string;
  password: string;
}

/** The demo accounts whose passwords anyone may know. */
export const PUBLIC_DEMO_ACCOUNTS: readonly PublicDemoAccount[] = [
  {
    role: 'member',
    email: DEMO_MEMBER_EMAIL,
    displayName: 'Demo Member',
    password: DEMO_MEMBER_PASSWORD,
  },
  {
    role: 'editor',
    email: DEMO_EDITOR_EMAIL,
    displayName: 'Demo Editor',
    password: DEMO_EDITOR_PASSWORD,
  },
];

/**
 * Synthetic critics own the generated ratings and sample reviews (see synthetic-activity.ts).
 * They are disabled and their password is a random secret that is never stored, so nobody can
 * sign in as them.
 */
export const CRITIC_COUNT = 30;

export interface CriticAccount {
  email: string;
  displayName: string;
}

/** Critic number `index` (0-based): `critic01@demo.local`, "Demo Critic 01". */
export function criticAccount(index: number): CriticAccount {
  const number = String(index + 1).padStart(2, '0');
  return { email: `critic${number}@demo.local`, displayName: `Demo Critic ${number}` };
}

export const CRITIC_ACCOUNTS: readonly CriticAccount[] = Array.from(
  { length: CRITIC_COUNT },
  (_, index) => criticAccount(index),
);
