import { NavLink, Outlet } from 'react-router';
import { PageHeading } from '@/components/layout/PageHeading';
import { cn } from '@/lib/utils';

/** Each section is its own route, so these are links (with aria-current), not ARIA tabs. */
const SECTIONS = [
  { to: 'users', label: 'Users' },
  { to: 'audit', label: 'Audit log' },
  { to: 'stats', label: 'Stats & maintenance' },
];

/** /admin: the heading and section links around the admin pages, which render in <Outlet />. */
export function AdminLayout() {
  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <PageHeading>Admin</PageHeading>
        <p className="text-muted-foreground">
          Accounts, the audit trail of every change, and the health of this server.
        </p>
      </header>
      <nav aria-label="Admin sections">
        {/* Scrolls sideways on the narrowest phones rather than wrapping under itself. */}
        <ul className="flex overflow-x-auto border-b border-border">
          {SECTIONS.map((section) => (
            <li key={section.to} className="shrink-0">
              <NavLink
                to={section.to}
                className={({ isActive }) =>
                  cn(
                    '-mb-px inline-flex h-11 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap motion-colors',
                    isActive
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )
                }
              >
                {section.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}
