import type { ReactNode } from 'react';
import { PageHeading } from '@/components/layout/PageHeading';
import { usePageTitle } from '@/lib/page-title';

interface StatusPageProps {
  /** Small line above the heading, e.g. "Error 404". */
  eyebrow: string;
  title: string;
  /** Tab title; defaults to `title`. */
  pageTitle?: string;
  children?: ReactNode;
  /** Links or buttons offering a way on. */
  actions?: ReactNode;
}

/** Shared layout for the 403, 404 and error pages: a centred "ticket" with a way back. */
export function StatusPage({ eyebrow, title, pageTitle, children, actions }: StatusPageProps) {
  usePageTitle(pageTitle ?? title);
  return (
    <section className="mx-auto flex max-w-xl flex-col items-center py-12 text-center sm:py-20">
      <p className="ticket tnum mb-5 px-4 py-1 text-xs font-semibold tracking-[0.2em] text-primary uppercase [--ticket-bg:var(--color-highlight)]">
        {eyebrow}
      </p>
      <PageHeading>{title}</PageHeading>
      {children && <div className="mt-4 grid gap-3 text-muted-foreground">{children}</div>}
      {actions && <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>}
    </section>
  );
}
