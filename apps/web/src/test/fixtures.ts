import type { SessionUser } from '@/features/auth/session';
import type { Role } from '@/lib/roles';

/** One signed-in user per role: `renderWithProviders(ui, { user: testUsers.editor })`. */
export const testUsers = {
  member: {
    id: 101,
    email: 'member@demo.local',
    displayName: 'Mina Member',
    role: 'member',
    isDemo: true,
  },
  editor: {
    id: 102,
    email: 'editor@demo.local',
    displayName: 'Eddie Editor',
    role: 'editor',
    isDemo: true,
  },
  admin: {
    id: 103,
    email: 'admin@demo.local',
    displayName: 'Ada Admin',
    role: 'admin',
    isDemo: false,
  },
} as const satisfies Record<Role, SessionUser>;
