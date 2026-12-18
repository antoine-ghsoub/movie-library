import type { ReactNode } from 'react';
import { MaintenancePanel } from '@/features/admin/components/MaintenancePanel';
import { RuntimePanel } from '@/features/admin/components/RuntimePanel';
import { StatsOverview } from '@/features/admin/components/StatsOverview';
import { usePageTitle } from '@/lib/page-title';

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <h3 id={id} className="font-display text-xl font-semibold tracking-tight">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * /admin/stats: catalog and community figures with charts, the live health of the server, and
 * the maintenance actions (export, demo reset). Maintenance sits here because the admin area
 * has three routes; it would move to its own route if one is added.
 */
export function AdminStatsPage() {
  usePageTitle('Stats & maintenance · Admin');
  return (
    <section aria-labelledby="stats-heading" className="grid gap-10">
      <h2 id="stats-heading" className="font-display text-2xl font-semibold tracking-tight">
        Stats &amp; maintenance
      </h2>
      <Part id="stats-catalog" title="Catalog and community">
        <StatsOverview />
      </Part>
      <Part id="stats-server" title="Server">
        <RuntimePanel />
      </Part>
      <Part id="stats-maintenance" title="Maintenance">
        <MaintenancePanel />
      </Part>
    </section>
  );
}
