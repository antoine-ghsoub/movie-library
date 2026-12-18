import { screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LoginInput } from '@/api';
import { queryKeys } from '@/api/queries';
import { expectNoAxeViolations } from '@/test/axe';
import { testMeta, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

/** Answers the sign-in with `user` and remembers what was sent. */
function acceptLogin(user: (typeof testUsers)[keyof typeof testUsers] = testUsers.member) {
  const sent: LoginInput[] = [];
  server.use(
    mockApi.post('/api/v1/auth/login', ({ body }) => {
      sent.push(body);
      return { user };
    }),
  );
  return sent;
}

async function openLogin(options: Parameters<typeof renderApp>[0] = {}) {
  const view = renderApp({ route: '/login?next=%2Fabout', ...options });
  await screen.findByRole('heading', { level: 1, name: 'Sign in' });
  return view;
}

// The first render waits for these lazy routes. Load them up front, so a cold start on a busy
// machine (every test file transforming modules at once) does not eat the first test's time.
beforeAll(
  () => Promise.all([import('@/features/auth/pages/LoginPage'), import('@/pages/AboutPage')]),
  60_000,
);

// Each test drives the whole app; give it room when the machine is busy.
const PAGE_TEST_TIMEOUT = 15_000;

describe('LoginPage', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('signs in with e-mail and password, then follows ?next', async () => {
    const sent = acceptLogin(testUsers.editor);
    const { userEvent, router, queryClient } = await openLogin();

    await userEvent.type(screen.getByLabelText('E-mail address'), '  editor@demo.local ');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'About Movie Library' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/about');
    // The address is trimmed, like the server does; the password is sent exactly as typed.
    expect(sent).toEqual([{ email: 'editor@demo.local', password: 'correct horse battery' }]);
    expect(queryClient.getQueryData(queryKeys.me)).toEqual(testUsers.editor);
  });

  it('says the credentials are wrong without saying which part', async () => {
    server.use(
      mockApi.post('/api/v1/auth/login', () =>
        problem(401, { detail: 'Wrong e-mail address or password.' }),
      ),
    );
    const { userEvent, router } = await openLogin();

    await userEvent.type(screen.getByLabelText('E-mail address'), 'nobody@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'not the password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not sign you in');
    expect(alert).toHaveTextContent('Wrong e-mail address or password.');
    expect(router.state.location.pathname).toBe('/login');
    // A 401 from the sign-in itself is not an expired session.
    expect(screen.queryByText('Your session has ended.')).not.toBeInTheDocument();
  });

  it('shows how long to wait when there were too many attempts', async () => {
    server.use(mockApi.post('/api/v1/auth/login', () => problem(429, { retryAfter: 42 })));
    const { userEvent } = await openLogin();

    await userEvent.type(screen.getByLabelText('E-mail address'), 'member@demo.local');
    await userEvent.type(screen.getByLabelText('Password'), 'guess');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 42 seconds.');
  });

  it('lists every problem and moves focus to them when the form is incomplete', async () => {
    const sent = acceptLogin();
    const { userEvent } = await openLogin();

    await userEvent.type(screen.getByLabelText('E-mail address'), 'not-an-address');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const summary = await screen.findByRole('group', { name: 'There are 2 problems' });
    expect(summary).toHaveFocus();
    expect(screen.getByLabelText('E-mail address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('E-mail address')).toHaveAccessibleDescription(
      'Enter an e-mail address like name@example.com.',
    );

    await userEvent.click(within(summary).getByRole('button', { name: 'Enter your password.' }));
    expect(screen.getByLabelText('Password')).toHaveFocus();
    expect(sent).toEqual([]);
  });

  it('shows and hides the password', async () => {
    const { userEvent } = await openLogin();
    const password = screen.getByLabelText('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });

    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByLabelText('E-mail address')).toHaveAttribute('autocomplete', 'username');

    await userEvent.click(toggle);
    expect(password).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(toggle);
    expect(password).toHaveAttribute('type', 'password');
  });

  it.each([
    ['Member', testUsers.member, 'member@demo.local', 'test-member-password'],
    ['Editor', testUsers.editor, 'editor@demo.local', 'test-editor-password'],
  ] as const)('signs in as Demo %s with one click', async (label, user, email, password) => {
    const sent = acceptLogin(user);
    const { userEvent, router } = await openLogin();

    await userEvent.click(screen.getByRole('button', { name: `Sign in as Demo ${label}` }));

    await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });
    expect(router.state.location.pathname).toBe('/about');
    expect(sent).toEqual([{ email, password }]);
  });

  it('explains each demo role and offers the admin only when the server lists it', async () => {
    await openLogin();
    const demo = screen.getByRole('region', { name: 'Try a demo account' });

    expect(
      within(demo).getByRole('button', { name: 'Sign in as Demo Member' }),
    ).toHaveAccessibleDescription('Browse the catalog, keep a watchlist, rate and review films.');
    expect(
      within(demo).getByRole('button', { name: 'Sign in as Demo Editor' }),
    ).toHaveAccessibleDescription(/add and edit films and moderate reviews/);
    expect(within(demo).queryByRole('button', { name: /Demo Admin/ })).not.toBeInTheDocument();
  });

  it('offers the admin demo account when the server publishes it', async () => {
    const sent = acceptLogin(testUsers.admin);
    const { userEvent } = await openLogin({
      meta: {
        demoAccounts: [
          ...testMeta.demoAccounts,
          { role: 'admin', email: 'admin@demo.local', password: 'test-admin-password' },
        ],
      },
    });

    const button = screen.getByRole('button', { name: 'Sign in as Demo Admin' });
    expect(button).toHaveAccessibleDescription(/manage accounts, read the audit log/);
    await userEvent.click(button);

    await waitFor(() =>
      expect(sent).toEqual([{ email: 'admin@demo.local', password: 'test-admin-password' }]),
    );
  });

  it('hides the demo section when the server lists no demo accounts', async () => {
    await openLogin({ meta: { demoAccounts: [] } });
    expect(screen.queryByRole('region', { name: 'Try a demo account' })).not.toBeInTheDocument();
  });

  it('shows a demo sign-in failure next to the demo buttons', async () => {
    server.use(mockApi.post('/api/v1/auth/login', () => problem(429, { retryAfter: 90 })));
    const { userEvent } = await openLogin();

    await userEvent.click(screen.getByRole('button', { name: 'Sign in as Demo Member' }));

    const demo = screen.getByRole('region', { name: 'Try a demo account' });
    expect(await within(demo).findByRole('alert')).toHaveTextContent('Try again in 2 minutes.');
  });

  it('warns that the connection is not encrypted', async () => {
    await openLogin();
    expect(screen.getByRole('note')).toHaveTextContent('Unencrypted connection');
    expect(screen.getByRole('note')).toHaveTextContent(/never a real password/);
  });

  it('links to sign-up, keeping ?next, only while registration is open', async () => {
    const open = await openLogin();
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
      'href',
      '/register?next=%2Fabout',
    );
    open.unmount();

    await openLogin({ meta: { registrationEnabled: false } });
    expect(screen.queryByRole('link', { name: 'Create an account' })).not.toBeInTheDocument();
  });

  it('has no axe violations, also with errors shown', async () => {
    server.use(mockApi.post('/api/v1/auth/login', () => problem(401)));
    const { userEvent } = await openLogin();
    await expectNoAxeViolations(document.body, { checkLandmarks: true });

    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('group', { name: 'There are 2 problems' });
    await userEvent.click(screen.getByRole('button', { name: 'Sign in as Demo Member' }));
    await screen.findByRole('alert');
    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });
});
