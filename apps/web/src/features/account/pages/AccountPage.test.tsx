import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ChangePasswordInput, User } from '@/api';
import { expectNoAxeViolations } from '@/test/axe';
import { testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

/** An account of one's own: demo accounts cannot change their password. */
const ada: User = {
  id: 240,
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  role: 'member',
  isDemo: false,
};

/** Puts `value` in the field as one paste: the page reacts to the value, not to each key. */
async function enter(userEvent: UserEvent, label: string, value: string) {
  await userEvent.click(screen.getByLabelText(label));
  await userEvent.paste(value);
}

async function openAccount(user: User = ada) {
  const view = renderApp({ route: '/account', user });
  await screen.findByRole('heading', { level: 1, name: 'Your account' });
  return view;
}

// The first render waits for these lazy routes. Load them up front, so a cold start on a busy
// machine (every test file transforming modules at once) does not eat the first test's time.
beforeAll(
  () =>
    Promise.all([
      import('@/features/account/pages/AccountPage'),
      import('@/features/auth/pages/LoginPage'),
    ]),
  60_000,
);

// Each test drives the whole app; give it room when the machine is busy.
const PAGE_TEST_TIMEOUT = 15_000;

describe('AccountPage', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('shows who is signed in and what the role allows', async () => {
    await openAccount({ ...ada, role: 'editor' });
    const profile = screen.getByRole('region', { name: 'Profile' });

    expect(within(profile).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(profile).getByText('ada@example.com')).toBeInTheDocument();
    expect(within(profile).getByText('Editor')).toBeInTheDocument();
    expect(within(profile).getByText(/moderate reviews/)).toBeInTheDocument();
  });

  it('asks anonymous visitors to sign in first', async () => {
    const { router } = renderApp({ route: '/account' });
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(router.state.location.search).toBe('?next=%2Faccount');
  });

  it('changes the password, sending only the two passwords', async () => {
    const sent: ChangePasswordInput[] = [];
    server.use(
      mockApi.patch('/api/v1/auth/password', ({ body }) => {
        sent.push(body);
      }),
    );
    const { userEvent } = await openAccount();

    await enter(userEvent, 'Current password', 'old password');
    await enter(userEvent, 'New password', 'a brand new one');
    await enter(userEvent, 'New password again', 'a brand new one');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByText('Password changed')).toBeInTheDocument();
    expect(
      screen.getByText('Your other sessions were signed out. This one stays signed in.'),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ currentPassword: 'old password', newPassword: 'a brand new one' }]);
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('New password')).toHaveValue('');
  });

  it('puts a wrong current password on its field', async () => {
    server.use(
      mockApi.patch('/api/v1/auth/password', () =>
        problem(400, {
          detail: 'The current password is wrong.',
          errors: [{ path: 'currentPassword', message: 'currentPassword is wrong' }],
        }),
      ),
    );
    const { userEvent } = await openAccount();

    await enter(userEvent, 'Current password', 'not it');
    await enter(userEvent, 'New password', 'a brand new one');
    await enter(userEvent, 'New password again', 'a brand new one');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    const summary = await screen.findByRole('group', { name: 'There is a problem' });
    expect(summary).toHaveFocus();
    const current = screen.getByLabelText('Current password');
    expect(current).toHaveAttribute('aria-invalid', 'true');
    expect(current).toHaveAccessibleDescription('This is not your current password.');
  });

  it('checks the new password before sending', async () => {
    const { userEvent } = await openAccount();

    await enter(userEvent, 'Current password', 'old password');
    await enter(userEvent, 'New password', 'too short');
    await enter(userEvent, 'New password again', 'too short');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(
      await screen.findByRole('button', { name: 'Use at least 10 characters.' }),
    ).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('New password'), ' now');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    const summary = await screen.findByRole('group', { name: 'There is a problem' });
    expect(
      within(summary).getByRole('button', { name: 'The two new passwords are not the same.' }),
    ).toBeInTheDocument();
    expect(summary).toHaveFocus();
  });

  it('explains instead of showing a form for demo accounts', async () => {
    await openAccount(testUsers.member);

    expect(screen.getByRole('note')).toHaveTextContent(
      'Demo accounts are shared, so their password cannot be changed.',
    );
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
  });

  it('shows the server’s reason when it refuses the change', async () => {
    server.use(
      mockApi.patch('/api/v1/auth/password', () =>
        problem(403, { detail: 'Demo accounts are shared, so their password cannot be changed.' }),
      ),
    );
    const { userEvent } = await openAccount();

    await enter(userEvent, 'Current password', 'old password');
    await enter(userEvent, 'New password', 'a brand new one');
    await enter(userEvent, 'New password again', 'a brand new one');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByRole('note')).toHaveTextContent(
      'Demo accounts are shared, so their password cannot be changed.',
    );
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
  });

  it('shows how long to wait after too many attempts', async () => {
    server.use(mockApi.patch('/api/v1/auth/password', () => problem(429, { retryAfter: 600 })));
    const { userEvent } = await openAccount();

    await enter(userEvent, 'Current password', 'old password');
    await enter(userEvent, 'New password', 'a brand new one');
    await enter(userEvent, 'New password again', 'a brand new one');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 10 minutes.');
  });

  it.each([
    ['an own account', ada],
    ['a demo account', testUsers.member],
  ])('has no axe violations for %s', async (_case, user) => {
    await openAccount(user);
    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });
});
