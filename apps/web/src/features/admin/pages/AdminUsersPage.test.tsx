import { screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AdminUser, UpdateUserInput } from '@/api';
import { makeAdminUser, ownAdminRow } from '@/features/admin/test-fixtures';
import { expectNoAxeViolations } from '@/test/axe';
import { makePage, testUsers } from '@/test/fixtures';
import { setMediaFeatures } from '@/test/mocks/match-media';
import { mockApi, problem } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const ada = makeAdminUser({
  id: 240,
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(),
});
const grace = makeAdminUser({
  id: 241,
  displayName: 'Grace Hopper',
  email: 'grace@example.com',
  role: 'editor',
  disabledAt: '2026-12-10T08:00:00.000Z',
});
const demoMember = makeAdminUser({ ...testUsers.member });

/** Serves `users` as one page and records every list query string. */
function serveUsers(users: AdminUser[] = [ownAdminRow, ada, grace, demoMember]) {
  const queries: string[] = [];
  server.use(
    mockApi.get('/api/v1/admin/users', ({ query }) => {
      queries.push(query.toString());
      return makePage(users);
    }),
  );
  return queries;
}

async function openUsers(route = '/admin/users') {
  const view = renderApp({ route, user: testUsers.admin });
  await screen.findByRole('heading', { level: 2, name: 'Users' });
  return view;
}

function row(name: string) {
  return screen.getByRole('rowheader', { name: new RegExp(name) }).closest('tr') as HTMLElement;
}

// The first render waits for these lazy routes. Load them up front, so a cold start on a busy
// machine (every test file transforming modules at once) does not eat the first test's time.
beforeAll(
  () =>
    Promise.all([
      import('@/features/admin/pages/AdminLayout'),
      import('@/features/admin/pages/AdminUsersPage'),
    ]),
  60_000,
);

// Each test drives the whole app; give it room when the machine is busy.
const PAGE_TEST_TIMEOUT = 15_000;

describe('AdminUsersPage', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('lists users with role, status, demo badge and last seen', async () => {
    serveUsers();
    await openUsers();

    const table = await screen.findByRole('table', { name: 'Users, newest first' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Name', 'E-mail address', 'Role', 'Status', 'Last seen', 'Actions']);

    const adaRow = row('Ada Lovelace');
    expect(within(adaRow).getByText('ada@example.com')).toBeInTheDocument();
    expect(
      within(adaRow).getByRole('combobox', { name: 'Role of Ada Lovelace' }),
    ).toHaveTextContent('Member');
    expect(within(adaRow).getByText('Active')).toBeInTheDocument();
    const lastSeen = within(adaRow).getByText('5 minutes ago');
    expect(lastSeen.closest('time')).toHaveAttribute('dateTime', ada.lastSeenAt);
    expect(lastSeen.closest('time')).toHaveAttribute('title');

    expect(within(row('Grace Hopper')).getByText('Disabled')).toBeInTheDocument();
    expect(within(row('Grace Hopper')).getByText('Never')).toBeInTheDocument();
    expect(within(row('Mina Member')).getByText('Demo')).toBeInTheDocument();
    expect(within(row('Ada Admin')).getByText('You')).toBeInTheDocument();
  });

  it('reads the filters from the URL and sends only those', async () => {
    const queries = serveUsers([ada]);
    await openUsers('/admin/users?q=ada&role=member&status=disabled&cursor=forged');

    await screen.findByRole('table');
    expect(queries).toEqual(['q=ada&role=member']);
    expect(screen.getByRole('searchbox', { name: 'Name or e-mail address' })).toHaveValue('ada');
    expect(screen.getByRole('combobox', { name: 'Role' })).toHaveTextContent('Member');
  });

  it('drops filter values the API would refuse', async () => {
    const queries = serveUsers([ada]);
    await openUsers('/admin/users?role=superuser&q=%20%20');

    await screen.findByRole('table');
    expect(queries).toEqual(['']);
  });

  it('puts each filter change in the URL, and clears them', async () => {
    const queries = serveUsers([ada]);
    const { userEvent, router } = await openUsers();
    await screen.findByRole('table');

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Name or e-mail address' }),
      ' ada ',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(router.state.location.search).toBe('?q=ada'));

    await userEvent.click(screen.getByRole('combobox', { name: 'Role' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Editor' }));
    await waitFor(() => expect(router.state.location.search).toBe('?q=ada&role=editor'));
    await waitFor(() => expect(queries.at(-1)).toBe('q=ada&role=editor'));

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.getByRole('searchbox', { name: 'Name or e-mail address' })).toHaveValue('');
  });

  it('loads the next page with the cursor and says when all are shown', async () => {
    const queries: string[] = [];
    server.use(
      mockApi.get('/api/v1/admin/users', ({ query }) => {
        queries.push(query.toString());
        return query.get('cursor') === 'page-2'
          ? makePage([grace], { total: 2 })
          : makePage([ada], { total: 2, nextCursor: 'page-2' });
      }),
    );
    const { userEvent } = await openUsers('/admin/users?role=member');

    expect(await screen.findByText('Showing 1 of 2 users')).toHaveAttribute('role', 'status');
    await userEvent.click(screen.getByRole('button', { name: 'Load more users' }));

    expect(await screen.findByRole('rowheader', { name: /Grace Hopper/ })).toBeInTheDocument();
    expect(queries).toEqual(['role=member', 'role=member&cursor=page-2']);
    const status = screen.getByText('Showing all 2 users');
    expect(screen.queryByRole('button', { name: 'Load more users' })).not.toBeInTheDocument();
    await waitFor(() => expect(status).toHaveFocus());
  });

  it('changes a role only after confirming, sending just the role', async () => {
    serveUsers();
    const sent: { id: string; body: UpdateUserInput }[] = [];
    server.use(
      mockApi.patch('/api/v1/admin/users/{id}', ({ params, body }) => {
        sent.push({ id: params.id, body });
        return { ...ada, role: 'editor' as const };
      }),
    );
    const { userEvent } = await openUsers();
    const adaRow = await waitFor(() => row('Ada Lovelace'));
    const apply = within(adaRow).getByRole('button', { name: 'Change role: Ada Lovelace' });
    expect(apply).toBeDisabled();

    await userEvent.click(within(adaRow).getByRole('combobox', { name: 'Role of Ada Lovelace' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Editor' }));
    expect(sent).toEqual([]);

    await userEvent.click(apply);
    const dialog = await screen.findByRole('alertdialog', { name: 'Make Ada Lovelace an editor?' });
    expect(dialog).toHaveAccessibleDescription(/signed out everywhere/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));

    expect(await screen.findByText('Ada Lovelace is now an editor')).toBeInTheDocument();
    expect(sent).toEqual([{ id: '240', body: { role: 'editor' } }]);
  });

  it.each([
    [
      'disables an active account',
      'Ada Lovelace',
      'Disable',
      'Disable account',
      true,
      /signed out on every device/,
    ],
    [
      'enables a disabled account',
      'Grace Hopper',
      'Enable',
      'Enable account',
      false,
      /sign in again/,
    ],
  ] as const)(
    '%s after confirming',
    async (_case, name, action, confirm, disabled, explanation) => {
      serveUsers();
      const sent: UpdateUserInput[] = [];
      server.use(
        mockApi.patch('/api/v1/admin/users/{id}', ({ body }) => {
          sent.push(body);
          return name === 'Ada Lovelace' ? ada : grace;
        }),
      );
      const { userEvent } = await openUsers();

      await userEvent.click(await screen.findByRole('button', { name: `${action}: ${name}` }));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveAccessibleDescription(explanation);
      await userEvent.click(within(dialog).getByRole('button', { name: confirm }));

      await waitFor(() => expect(sent).toEqual([{ disabled }]));
    },
  );

  it('signs a user out everywhere', async () => {
    serveUsers();
    const revoked: string[] = [];
    server.use(
      mockApi.delete('/api/v1/admin/users/{id}/sessions', ({ params }) => {
        revoked.push(params.id);
      }),
    );
    const { userEvent } = await openUsers();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign out everywhere: Mina Member' }),
    );
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Sign out everywhere',
      }),
    );

    expect(await screen.findByText('Mina Member is signed out everywhere')).toBeInTheDocument();
    expect(revoked).toEqual([String(demoMember.id)]);
  });

  it('locks the controls the server would refuse, saying why', async () => {
    serveUsers();
    await openUsers();
    await screen.findByRole('table');

    const own = row('Ada Admin');
    expect(within(own).getByRole('combobox', { name: 'Role of Ada Admin' })).toBeDisabled();
    expect(within(own).getByRole('button', { name: 'Disable: Ada Admin' })).toBeDisabled();
    expect(
      within(own).getByText('This is your account: another admin has to change it.'),
    ).toBeVisible();
    expect(
      within(own).getByRole('combobox', { name: 'Role of Ada Admin' }),
    ).toHaveAccessibleDescription('This is your account: another admin has to change it.');

    const demo = row('Mina Member');
    expect(within(demo).getByRole('combobox', { name: 'Role of Mina Member' })).toBeDisabled();
    expect(within(demo).getByRole('button', { name: 'Disable: Mina Member' })).toBeDisabled();
    expect(within(demo).getByText(/Shared demo account/)).toBeVisible();
    // Ending a demo account's sessions changes nothing shared, so the server allows it.
    expect(
      within(demo).getByRole('button', { name: 'Sign out everywhere: Mina Member' }),
    ).toBeEnabled();

    expect(
      within(row('Ada Lovelace')).getByRole('button', { name: 'Disable: Ada Lovelace' }),
    ).toBeEnabled();
  });

  it('shows the server’s reason when it still refuses a change', async () => {
    serveUsers();
    server.use(
      mockApi.patch('/api/v1/admin/users/{id}', () =>
        problem(403, {
          detail: 'This is the last active admin. Make another user an admin first.',
        }),
      ),
    );
    const { userEvent } = await openUsers();

    await userEvent.click(await screen.findByRole('button', { name: 'Disable: Ada Lovelace' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Disable account',
      }),
    );

    expect(await screen.findByText('The account was not disabled')).toBeInTheDocument();
    expect(
      screen.getByText('This is the last active admin. Make another user an admin first.'),
    ).toBeInTheDocument();
    // The dialog stays open, so the admin can cancel.
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('shows one card per user on narrow screens, without a table', async () => {
    setMediaFeatures({ width: 360 });
    serveUsers();
    await openUsers();

    const list = await screen.findByRole('list', { name: 'Users' });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const card = within(list).getByRole('article', { name: /Ada Lovelace/ });
    expect(
      within(card).getByRole('combobox', { name: 'Role of Ada Lovelace' }),
    ).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Disable: Ada Lovelace' })).toBeInTheDocument();
  });

  it('offers to clear filters that match nobody', async () => {
    serveUsers([]);
    const { userEvent, router } = await openUsers('/admin/users?q=nobody');

    expect(
      await screen.findByRole('heading', { level: 3, name: 'No users match these filters' }),
    ).toBeInTheDocument();
    const clear = screen.getAllByRole('button', { name: 'Clear filters' });
    await userEvent.click(clear.at(-1)!);
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('offers a retry when the list fails to load', async () => {
    server.use(mockApi.get('/api/v1/admin/users', () => problem(500)));
    await openUsers();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the users');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it.each([
    ['table', 1280],
    ['cards', 360],
  ] as const)('has no axe violations as a %s', async (_layout, width) => {
    setMediaFeatures({ width });
    serveUsers();
    await openUsers();
    await screen.findByText('Showing all 4 users');
    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });
});
