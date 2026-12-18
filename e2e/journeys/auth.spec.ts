import { uniqueSuffix } from '../support/api';
import { expect, test } from '../support/fixtures';

/* Sign-in and registration pages, over plain HTTP like the real server. */

test.describe('sign in and registration', () => {
  test('sign in with a demo button returns to `next`, then sign out', async ({
    page,
    pageIssues,
  }) => {
    // 1. A guarded page sends an anonymous visitor to /login?next=/watchlist.
    await page.goto('/watchlist');
    await expect(page).toHaveURL('/login?next=%2Fwatchlist');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    // 2. The plain-HTTP notice is part of the page.
    await expect(page.getByRole('note')).toContainText('Unencrypted connection');

    // 3. One click on the demo member button signs in and lands on the watchlist.
    await page
      .getByRole('region', { name: 'Try a demo account' })
      .getByRole('button', { name: 'Sign in as Demo Member' })
      .click();
    await expect(page).toHaveURL('/watchlist');
    await expect(page.getByRole('heading', { level: 1, name: 'Your watchlist' })).toBeVisible();
    const menu = page.getByRole('button', { name: 'Demo Member, account menu' });
    await expect(menu).toBeVisible();

    // 4. Sign out from the account menu: anonymous again.
    await menu.click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
    pageIssues.expectNone();
  });

  test('a wrong password shows an error on the form', async ({ page }) => {
    await page.goto('/login');
    const form = page.getByRole('region', { name: 'With your e-mail address' });
    await form.getByRole('textbox', { name: 'E-mail address' }).fill('member@demo.local');
    await form.getByRole('textbox', { name: 'Password' }).fill('not-the-password');
    await form.getByRole('button', { name: 'Sign in' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'Could not sign you in' });
    await expect(alert).toContainText('Wrong e-mail address or password.');
    await expect(page).toHaveURL(/\/login/);
  });

  test('empty fields are listed in an error summary that links to them', async ({ page }) => {
    await page.goto('/login');
    await page
      .getByRole('region', { name: 'With your e-mail address' })
      .getByRole('button', { name: 'Sign in' })
      .click();
    const summary = page.getByRole('group', { name: 'There are 2 problems' });
    await expect(summary).toBeVisible();
    await summary.getByRole('button', { name: 'Enter your password.' }).click();
    await expect(page.getByRole('textbox', { name: 'Password' })).toBeFocused();
  });

  test('registration, with the plain-HTTP notice and password checks', async ({ page }) => {
    const suffix = uniqueSuffix();
    const displayName = `E2E UI ${suffix}`;

    // 1. The notice is shown above the form, before any password is typed.
    await page.goto('/register');
    await expect(page.getByRole('heading', { level: 1, name: 'Create an account' })).toBeVisible();
    await expect(page.getByRole('note')).toContainText('Unencrypted connection');

    // 2. Client-side validation: a short password is refused next to its field.
    const form = page.getByRole('region', { name: 'Sign-up form' });
    await form.getByRole('textbox', { name: 'Display name' }).fill(displayName);
    await form
      .getByRole('textbox', { name: 'E-mail address' })
      .fill(`e2e-ui-${suffix}@example.com`);
    const password = form.getByRole('textbox', { name: 'Password' });
    await password.fill('short');
    await form.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('group', { name: 'There is a problem' })).toContainText(
      'Use at least 10 characters.',
    );
    await expect(password).toHaveAttribute('aria-invalid', 'true');

    // 3. "Show password" reveals what was typed.
    await form.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');

    // 4. A valid password creates the account and signs in.
    await password.fill(`e2e-${suffix}-long-enough`);
    await expect(form.getByRole('status').filter({ hasText: 'Long enough.' })).toBeAttached();
    await form.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('button', { name: `${displayName}, account menu` })).toBeVisible();
  });

  test('an address that already has an account is reported on its field', async ({
    page,
    newMember,
  }) => {
    const { user } = await newMember('taken');
    await page.goto('/register');
    const form = page.getByRole('region', { name: 'Sign-up form' });
    await form.getByRole('textbox', { name: 'Display name' }).fill(`E2E UI ${uniqueSuffix()}`);
    await form.getByRole('textbox', { name: 'E-mail address' }).fill(user.email);
    await form.getByRole('textbox', { name: 'Password' }).fill(`e2e-${uniqueSuffix()}-long`);
    await form.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('group', { name: 'There is a problem' })).toContainText(
      'This e-mail address already has an account.',
    );
    await expect(form.getByRole('textbox', { name: 'E-mail address' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});
