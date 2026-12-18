import { storageStatePath } from '../support/env';
import { expect, test } from '../support/fixtures';

test.describe('route guards, anonymous', () => {
  test('a member page redirects to sign-in and keeps the way back in `next`', async ({ page }) => {
    await page.goto('/watchlist');
    await expect(page).toHaveURL('/login?next=%2Fwatchlist');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('staff pages redirect to sign-in too, with their query string', async ({ page }) => {
    await page.goto('/admin/audit?page=2');
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get('next')).toBe('/admin/audit?page=2');
  });

  test('the header "Sign in" link remembers the current page', async ({ page }) => {
    await page.goto('/about');
    await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('/login?next=%2Fabout');
  });
});

test.describe('route guards, member', () => {
  test.use({ storageState: storageStatePath('member') });

  test('/admin shows the forbidden page in place', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL('/admin');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Staff only beyond this point' }),
    ).toBeVisible();
    await expect(page.getByText('403 Forbidden')).toBeVisible();
    await expect(
      page.getByText(/You are signed in as Demo Member, who has the member role/),
    ).toBeVisible();
    await expect(page).toHaveTitle('Access denied · Movie Library');
  });

  test('editor pages are forbidden as well', async ({ page }) => {
    for (const path of ['/moderation', '/movies/new']) {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Staff only beyond this point' }),
      ).toBeVisible();
    }
  });

  test('staff links are not offered in the header', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link', { name: 'Watchlist' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Admin' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Moderation' })).toHaveCount(0);
  });

  test('a signed-in member opening /login is sent on to `next`', async ({ page }) => {
    await page.goto('/login?next=%2Fabout');
    await expect(page).toHaveURL('/about');
  });

  test('`next` never leads off the site', async ({ page }) => {
    await page.goto('/login?next=%2F%2Fexample.com%2Fphish');
    await expect(page).toHaveURL('/');
  });
});

test.describe('route guards, editor', () => {
  test.use({ storageState: storageStatePath('editor') });

  test('/admin is forbidden for an editor', async ({ page }) => {
    await page.goto('/admin/users');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Staff only beyond this point' }),
    ).toBeVisible();
  });
});
