import {
  Bookmark,
  Clapperboard,
  Info,
  LayoutDashboard,
  MessageSquareText,
  SquarePlus,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/roles';

/**
 * Every navigation link in the header, in display order. To add a page to the navigation, add
 * an item here; the header, the mobile menu and the user menu all read this file.
 *
 * `minRole: null` means everyone, including anonymous visitors. Hiding a link is only a
 * convenience: the route itself is protected by RequireRole in src/app/router.tsx and by the API.
 */
export interface NavItem {
  to: string;
  label: string;
  minRole: Role | null;
  icon: LucideIcon;
  /** Only mark the link as current on an exact match (needed for "/"). */
  end?: boolean;
}

/** Main sections, shown in the header bar (and the mobile menu). */
export const primaryNav: readonly NavItem[] = [
  { to: '/', label: 'Browse', minRole: null, icon: Clapperboard, end: true },
  { to: '/watchlist', label: 'Watchlist', minRole: 'member', icon: Bookmark },
  { to: '/movies/new', label: 'Add film', minRole: 'editor', icon: SquarePlus },
  { to: '/moderation', label: 'Moderation', minRole: 'editor', icon: MessageSquareText },
  { to: '/admin', label: 'Admin', minRole: 'admin', icon: LayoutDashboard },
];

/** Secondary pages, shown in the user menu (and the mobile menu). */
export const secondaryNav: readonly NavItem[] = [
  { to: '/account', label: 'Account', minRole: 'member', icon: UserRound },
  { to: '/about', label: 'About & credits', minRole: null, icon: Info },
];

export function visibleNavItems(
  items: readonly NavItem[],
  hasRole: (minRole: Role) => boolean,
): NavItem[] {
  return items.filter((item) => item.minRole === null || hasRole(item.minRole));
}
