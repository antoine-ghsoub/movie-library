import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AuditEntry } from '@/api';
import { makeAuditEntry } from '@/features/admin/test-fixtures';
import { expectNoAxeViolations } from '@/test/axe';
import { makePage, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const titleChange = makeAuditEntry({
  id: 900,
  action: 'movie.update',
  entityType: 'movie',
  entityId: 42,
  diff: { title: { from: 'Alien', to: 'Aliens' }, runtimeMinutes: { from: null, to: 137 } },
});
const roleChange = makeAuditEntry({
  id: 899,
  action: 'user.role_change',
  entityType: 'user',
  entityId: 240,
  actor: { id: 7, displayName: 'Grace Hopper' },
  diff: { role: { from: 'member', to: 'editor' } },
  requestId: 'f00dfeed-0000-4000-8000-000000000001',
});
const reset = makeAuditEntry({
  id: 898,
  action: 'demo.reset',
  entityType: 'demo',
  entityId: null,
  actor: null,
  diff: null,
  requestId: null,
});

function serveAudit(entries: AuditEntry[] = [titleChange, roleChange, reset]) {
  const queries: string[] = [];
  server.use(
    mockApi.get('/api/v1/admin/audit-log', ({ query }) => {
      queries.push(query.toString());
      return makePage(entries);
    }),
  );
  return queries;
}

async function openAudit(route = '/admin/audit') {
  const view = renderApp({ route, user: testUsers.admin });
  await screen.findByRole('heading', { level: 2, name: 'Audit log' });
  return view;
}

function entry(name: string) {
  return screen.getByRole('article', { name });
}

// The first render waits for these lazy routes. Load them up front, so a cold start on a busy
// machine (every test file transforming modules at once) does not eat the first test's time.
beforeAll(
  () =>
    Promise.all([
      import('@/features/admin/pages/AdminLayout'),
      import('@/features/admin/pages/AdminAuditPage'),
    ]),
  60_000,
);

// Each test drives the whole app; give it room when the machine is busy.
const PAGE_TEST_TIMEOUT = 15_000;

describe('AdminAuditPage', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('shows each entry with time, actor, readable action, entity, request id and changes', async () => {
    serveAudit();
    await openAudit();

    const edit = await screen.findByRole('article', { name: 'Film edited' });
    expect(within(edit).getByRole('link', { name: 'Film #42' })).toHaveAttribute(
      'href',
      '/movies/42',
    );
    expect(within(edit).getByRole('link', { name: /Ada Admin/ })).toHaveAttribute(
      'href',
      '/admin/audit?actor=103',
    );
    expect(edit.querySelector('time')).toHaveAttribute('dateTime', titleChange.createdAt);

    // The diff reads as "field: from → to"; screen readers hear "changed to" for the arrow.
    const title = within(edit).getByText('Title').closest('div') as HTMLElement;
    expect(title).toHaveTextContent('TitleAlien→ changed to Aliens');
    const runtime = within(edit).getByText('Runtime (minutes)').closest('div') as HTMLElement;
    expect(runtime).toHaveTextContent('empty→ changed to 137');

    // A short request id, with the full one on focus.
    const requestId = within(edit).getByRole('button', { name: '0b7c3c1e, request id' });
    act(() => requestId.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '0b7c3c1e-6a43-4d47-9c39-2c6f1d1f8a52',
    );

    const role = entry('Role changed');
    expect(within(role).getByText('User #240')).toBeInTheDocument();
    expect(within(role).getByText('Role').closest('div')).toHaveTextContent(
      'member→ changed to editor',
    );

    const system = entry('Demo data reset');
    expect(within(system).getByText('The system')).toBeInTheDocument();
    expect(within(system).getByText('Demo data')).toBeInTheDocument();
    expect(within(system).queryByRole('button', { name: /request id/ })).not.toBeInTheDocument();
  });

  it('renders HTML-looking text in a diff as text, never as markup', async () => {
    const hostile = '<img src=x onerror="alert(1)"><b>bold</b>';
    serveAudit([makeAuditEntry({ id: 950, diff: { overview: { from: 'Calm.', to: hostile } } })]);
    const { container } = await openAudit();

    const edit = await screen.findByRole('article', { name: 'Film edited' });
    expect(within(edit).getByText(hostile)).toBeInTheDocument();
    expect(container.querySelector('article img, article b')).toBeNull();
  });

  it('reads the filters from the URL and sends only valid ones', async () => {
    const queries = serveAudit();
    await openAudit('/admin/audit?action=user.role_change&entityType=user&actor=7&actor2=1');
    await screen.findByRole('article', { name: 'Film edited' });

    expect(queries).toEqual(['action=user.role_change&entityType=user&actor=7']);
    expect(screen.getByRole('combobox', { name: 'Action' })).toHaveTextContent('Role changed');
    expect(screen.getByRole('combobox', { name: 'Entity' })).toHaveTextContent('User');
    expect(screen.getByRole('textbox', { name: 'Actor (user id)' })).toHaveValue('7');
  });

  it('ignores filter values the API would refuse', async () => {
    const queries = serveAudit();
    await openAudit('/admin/audit?action=DROP%20TABLE&entityType=Movie&actor=0');
    await screen.findByRole('article', { name: 'Film edited' });
    expect(queries).toEqual(['']);
  });

  it('applies each filter through the URL', async () => {
    const queries = serveAudit();
    const { userEvent, router } = await openAudit();
    await screen.findByRole('article', { name: 'Film edited' });

    await userEvent.click(screen.getByRole('combobox', { name: 'Action' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Film edited' }));
    await waitFor(() => expect(router.state.location.search).toBe('?action=movie.update'));

    await userEvent.click(screen.getByRole('combobox', { name: 'Entity' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Film' }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?action=movie.update&entityType=movie'),
    );

    await userEvent.type(screen.getByRole('textbox', { name: 'Actor (user id)' }), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(router.state.location.search).toBe('?action=movie.update&entityType=movie&actor=12'),
    );
    await waitFor(() =>
      expect(queries.at(-1)).toBe('action=movie.update&entityType=movie&actor=12'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('refuses an actor that is not a user id', async () => {
    serveAudit();
    const { userEvent, router } = await openAudit();
    const actor = screen.getByRole('textbox', { name: 'Actor (user id)' });

    await userEvent.type(actor, 'ada');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(actor).toHaveAttribute('aria-invalid', 'true');
    expect(actor).toHaveAccessibleDescription('Enter a user id: a whole number from 1.');
    expect(router.state.location.search).toBe('');
  });

  it('filters by an actor from their entry', async () => {
    const queries = serveAudit();
    const { userEvent, router } = await openAudit('/admin/audit?entityType=user');

    const role = await screen.findByRole('article', { name: 'Role changed' });
    await userEvent.click(within(role).getByRole('link', { name: /Grace Hopper/ }));

    await waitFor(() => expect(router.state.location.search).toBe('?entityType=user&actor=7'));
    await waitFor(() => expect(queries.at(-1)).toBe('entityType=user&actor=7'));
  });

  it('pages with the cursor', async () => {
    const queries: string[] = [];
    server.use(
      mockApi.get('/api/v1/admin/audit-log', ({ query }) => {
        queries.push(query.toString());
        return query.get('cursor')
          ? makePage([reset], { total: 3 })
          : makePage([titleChange, roleChange], { total: 3, nextCursor: 'older' });
      }),
    );
    const { userEvent } = await openAudit('/admin/audit?entityType=movie');

    expect(await screen.findByText('Showing 2 of 3 entries')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more entries' }));

    expect(await screen.findByRole('article', { name: 'Demo data reset' })).toBeInTheDocument();
    expect(queries).toEqual(['entityType=movie', 'entityType=movie&cursor=older']);
    expect(screen.getByText('Showing all 3 entries')).toBeInTheDocument();
  });

  it('says so when a next page fails, and retries it', async () => {
    let failNext = true;
    server.use(
      mockApi.get('/api/v1/admin/audit-log', ({ query }) => {
        if (!query.get('cursor')) return makePage([titleChange], { total: 2, nextCursor: 'older' });
        if (failNext) {
          failNext = false;
          return problem(500);
        }
        return makePage([reset], { total: 2 });
      }),
    );
    const { userEvent } = await openAudit();

    await userEvent.click(await screen.findByRole('button', { name: 'Load more entries' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load more');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('article', { name: 'Demo data reset' })).toBeInTheDocument();
  });

  it('shows an empty state with a way out of the filters', async () => {
    serveAudit([]);
    await openAudit('/admin/audit?action=movie.restore');
    expect(
      await screen.findByRole('heading', { level: 3, name: 'No entries match these filters' }),
    ).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    serveAudit();
    await openAudit();
    await screen.findByRole('article', { name: 'Film edited' });
    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });
});
