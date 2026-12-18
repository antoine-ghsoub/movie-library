import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RegisterInput, User } from '@/api';
import { queryKeys } from '@/api/queries';
import { expectNoAxeViolations } from '@/test/axe';
import { mockApi, problem } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const newMember: User = {
  id: 240,
  email: 'ada@example.com',
  displayName: 'Ada',
  role: 'member',
  isDemo: false,
};

function acceptRegistration() {
  const sent: RegisterInput[] = [];
  server.use(
    mockApi.post(
      '/api/v1/auth/register',
      ({ body }) => {
        sent.push(body);
        return { user: newMember };
      },
      { status: 201 },
    ),
  );
  return sent;
}

/** Answers every sign-up with `respond()`, e.g. a problem. */
function failRegistration(respond: () => Response) {
  // The endpoint's success status is 201, which the typed mock asks for even here.
  server.use(mockApi.post('/api/v1/auth/register', respond, { status: 201 }));
}

async function openRegister() {
  const view = renderApp({ route: '/register?next=%2Fabout' });
  await screen.findByRole('heading', { level: 1, name: 'Create an account' });
  return view;
}

/** Fills the form; `paste` is used so long values do not take a keystroke each. */
async function fill(
  userEvent: UserEvent,
  values: { displayName?: string; email?: string; password?: string },
) {
  for (const [label, value] of [
    ['Display name', values.displayName],
    ['E-mail address', values.email],
    ['Password', values.password],
  ] as const) {
    if (value === undefined) continue;
    const field = screen.getByLabelText(label);
    await userEvent.clear(field);
    await userEvent.click(field);
    await userEvent.paste(value);
  }
}

const VALID = { displayName: 'Ada', email: 'ada@example.com', password: 'ten chars!' };

// The first render waits for these lazy routes. Load them up front, so a cold start on a busy
// machine (every test file transforming modules at once) does not eat the first test's time.
beforeAll(() => Promise.all([import('@/features/auth/pages/RegisterPage')]), 60_000);

// Each test drives the whole app; give it room when the machine is busy.
const PAGE_TEST_TIMEOUT = 15_000;

describe('RegisterPage', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('creates the account, signs in and follows ?next', async () => {
    const sent = acceptRegistration();
    const { userEvent, router, queryClient } = await openRegister();

    await fill(userEvent, {
      displayName: '  Ada  ',
      email: ' ada@example.com',
      password: ' spaced  out ',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });
    expect(router.state.location.pathname).toBe('/about');
    // Name and address are trimmed as the server does; the password is kept exactly.
    expect(sent).toEqual([
      { displayName: 'Ada', email: 'ada@example.com', password: ' spaced  out ' },
    ]);
    expect(queryClient.getQueryData(queryKeys.me)).toEqual(newMember);
  });

  it('shows the password rules before anyone types, and counts the length neutrally', async () => {
    const { userEvent } = await openRegister();
    const password = screen.getByLabelText('Password');

    expect(password).toHaveAccessibleDescription(/10 to 128 characters/);
    expect(password).toHaveAccessibleDescription(
      /Choose a throwaway password: this connection is not encrypted\./,
    );
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByText('0 characters')).toBeInTheDocument();

    await fill(userEvent, { password: 'nine char' });
    expect(screen.getByText('9 characters · Needs at least 10 characters.')).toBeInTheDocument();
    await userEvent.type(password, 's');
    expect(screen.getByText('10 characters · Long enough.')).toBeInTheDocument();
    // Screen readers hear the change of state only, from a live region.
    expect(screen.getByText('Long enough.', { selector: '[role="status"]' })).toBeInTheDocument();
  });

  it.each([
    [
      'a password of 9 characters',
      { password: '123456789' },
      'Password',
      'Use at least 10 characters.',
    ],
    [
      'a password of 129 characters',
      { password: 'x'.repeat(129) },
      'Password',
      'Use at most 128 characters.',
    ],
    ['a blank display name', { displayName: '   ' }, 'Display name', 'Enter a display name.'],
    [
      'a display name of 51 characters',
      { displayName: 'n'.repeat(51) },
      'Display name',
      'Use at most 50 characters.',
    ],
    [
      'an address without a domain',
      { email: 'ada@' },
      'E-mail address',
      'Enter an e-mail address like name@example.com.',
    ],
    [
      'an address of 255 characters',
      { email: `${'a'.repeat(243)}@example.com` },
      'E-mail address',
      'An e-mail address has at most 254 characters.',
    ],
  ] as const)('refuses %s before sending', async (_case, change, label, message) => {
    const sent = acceptRegistration();
    const { userEvent } = await openRegister();

    await fill(userEvent, { ...VALID, ...change });
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const summary = await screen.findByRole('group', { name: 'There is a problem' });
    expect(summary).toHaveFocus();
    expect(within(summary).getByRole('button', { name: message })).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    expect(sent).toEqual([]);
  });

  it.each([
    ['a password of exactly 10 characters', { password: '1234567890' }],
    ['a password of exactly 128 characters', { password: 'x'.repeat(128) }],
    ['a display name of exactly 50 characters', { displayName: 'n'.repeat(50) }],
  ] as const)('accepts %s', async (_case, change) => {
    const sent = acceptRegistration();
    const { userEvent } = await openRegister();

    await fill(userEvent, { ...VALID, ...change });
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });
    expect(sent).toHaveLength(1);
  });

  it('puts "already registered" on the e-mail field', async () => {
    failRegistration(() =>
      problem(409, {
        detail: 'An account with this e-mail address already exists.',
        errors: [{ path: 'email', message: 'email is already registered' }],
      }),
    );
    const { userEvent, router } = await openRegister();

    await fill(userEvent, VALID);
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const summary = await screen.findByRole('group', { name: 'There is a problem' });
    expect(summary).toHaveFocus();
    const email = screen.getByLabelText('E-mail address');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription(/This e-mail address already has an account/);
    expect(router.state.location.pathname).toBe('/register');
  });

  it.each([
    ['closed', 'Registration is closed on this server.'],
    ['full', 'This server has reached its account limit, so registration is closed.'],
  ])('replaces the form with a full message when sign-up is %s', async (_case, detail) => {
    failRegistration(() => problem(403, { detail }));
    const { userEvent } = await openRegister();

    await fill(userEvent, VALID);
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'New accounts are not accepted right now',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(detail)).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in instead' })).toHaveAttribute(
      'href',
      '/login?next=%2Fabout',
    );
  });

  it('shows how long to wait after too many sign-ups', async () => {
    failRegistration(() => problem(429, { retryAfter: 1800 }));
    const { userEvent } = await openRegister();

    await fill(userEvent, VALID);
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 30 minutes.');
  });

  it('warns that the connection is not encrypted', async () => {
    await openRegister();
    expect(screen.getByRole('note')).toHaveTextContent('Unencrypted connection');
  });

  it('has no axe violations, also with errors shown', async () => {
    const { userEvent } = await openRegister();
    await expectNoAxeViolations(document.body, { checkLandmarks: true });

    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByRole('group', { name: 'There are 3 problems' });
    await expectNoAxeViolations(document.body, { checkLandmarks: true });
  });
});
