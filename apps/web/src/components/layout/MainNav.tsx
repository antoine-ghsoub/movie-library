import { NavLink } from 'react-router';
import { primaryNav, visibleNavItems } from '@/app/nav';
import { useSession } from '@/features/auth/session';
import { cn } from '@/lib/utils';

/** Header navigation from md up. NavLink adds aria-current="page" to the current section. */
export function MainNav() {
  const { hasRole } = useSession();
  const items = visibleNavItems(primaryNav, hasRole);

  return (
    <nav aria-label="Main">
      <ul className="flex items-center gap-1">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'relative inline-flex h-9 items-center rounded-full px-3 text-sm font-medium motion-colors',
                  // The current section gets a short amber bar, like a lit marquee bulb row.
                  "after:absolute after:inset-x-3 after:-bottom-[0.6875rem] after:h-0.5 after:rounded-full after:content-['']",
                  isActive
                    ? 'text-foreground after:bg-primary'
                    : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                )
              }
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
