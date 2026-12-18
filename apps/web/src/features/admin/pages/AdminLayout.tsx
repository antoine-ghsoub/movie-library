// STUB from the web foundation: the admin feature replaces this file's contents.
// Keep the export name: src/app/router.tsx lazy-loads it. The section pages render in <Outlet />.
import { NavLink, Outlet } from 'react-router';
import { PageHeading } from '@/components/layout/PageHeading';
import { cn } from '@/lib/utils';

const SECTIONS = [
  { to: 'users', label: 'Users' },
  { to: 'audit', label: 'Audit log' },
  { to: 'stats', label: 'Stats' },
];

export function AdminLayout() {
  return (
    <section className="grid gap-6">
      <PageHeading>Admin</PageHeading>
      <nav aria-label="Admin sections">
        <ul className="flex gap-1 border-b border-border">
          {SECTIONS.map((section) => (
            <li key={section.to}>
              <NavLink
                to={section.to}
                className={({ isActive }) =>
                  cn(
                    '-mb-px inline-flex h-10 items-center border-b-2 px-3 text-sm font-medium',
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
    </section>
  );
}
