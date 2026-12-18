import { ChevronDown, LogOut } from 'lucide-react';
import { Link } from 'react-router';
import { secondaryNav, visibleNavItems } from '@/app/nav';
import { AccountSummary, initials } from '@/components/layout/AccountSummary';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession, useSignOut, type SessionUser } from '@/features/auth/session';

/**
 * The signed-in user's menu: name, email, role, secondary pages and "Sign out".
 * Loaded on demand by UserMenu, so anonymous visitors never download the menu code.
 */
export function AccountMenu({ user }: { user: SessionUser }) {
  const { hasRole } = useSession();
  const signOut = useSignOut();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-10 gap-2 pr-3 pl-1.5"
          // Starts with the visible text (WCAG 2.5.3 Label in Name), so voice control can target it.
          aria-label={`${user.displayName}, account menu`}
        >
          <Avatar aria-hidden>
            <AvatarFallback>{initials(user.displayName)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-40 truncate lg:inline">{user.displayName}</span>
          <ChevronDown className="text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="py-2">
          <AccountSummary user={user} />
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {visibleNavItems(secondaryNav, hasRole).map((item) => (
          <DropdownMenuItem key={item.to} asChild>
            <Link to={item.to}>
              <item.icon aria-hidden />
              {item.label}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
