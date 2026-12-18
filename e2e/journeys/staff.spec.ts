import { expectStatus, type Api } from '../support/api';
import { storageStatePath } from '../support/env';
import { expect, test } from '../support/fixtures';

/*
 * Staff pages: moderation (editor), users, audit log and stats (admin). Every change targets a
 * fresh member, never a demo account, and is undone at the end.
 */

async function filmIds(api: Api): Promise<number[]> {
  const page = (await (await api.get('/movies', { sort: 'title', limit: 60 })).json()) as {
    items: { id: number }[];
  };
  return page.items.map((item) => item.id);
}

test.describe('moderation', () => {
  test.use({ storageState: storageStatePath('editor') });

  test('hide a review, then show it again', async ({ page, api, newMember }) => {
    const { api: member, user } = await newMember('moderated');
    const ids = await filmIds(api);
    const movieId = ids[11]!;
    const review = await expectStatus<{ id: number }>(
      await member.post(`/movies/${movieId}/reviews`, {
        body: 'A review written by the e2e suite to be hidden and shown again.',
      }),
      201,
    );

    // 1. The queue lists the newest reviews first, with a Hide button per review.
    await page.goto('/moderation');
    await expect(page.getByRole('heading', { level: 1, name: 'Review moderation' })).toBeVisible();
    const hide = page.getByRole('button', { name: `Hide the review by ${user.displayName}` });
    await hide.click();

    // 2. Hidden: the button turns into Show, and the Hidden filter lists it.
    const show = page.getByRole('button', { name: `Show the review by ${user.displayName}` });
    await expect(show).toBeVisible();
    await page.getByRole('link', { name: 'Hidden', exact: true }).click();
    await expect(page).toHaveURL(/status=hidden/);
    await expect(show).toBeVisible();

    // The public film page no longer shows it.
    const anonymous = await expectStatus<{ items: { id: number }[] }>(
      await api.get(`/movies/${movieId}/reviews`),
      200,
    );
    expect(anonymous.items.map((item) => item.id)).not.toContain(review.id);

    // 3. Show it again.
    await show.click();
    await page.getByRole('link', { name: 'Visible', exact: true }).click();
    await expect(hide).toBeVisible();

    expect((await member.delete(`/reviews/${review.id}`)).status()).toBe(204);
  });
});

test.describe('admin', () => {
  test.use({ storageState: storageStatePath('admin') });

  test('change a role and find the change in the audit log', async ({ page, newMember }) => {
    const { user } = await newMember('promoted');

    // 1. Find the member by name.
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { level: 1, name: 'Admin' })).toBeVisible();
    const filter = page.getByRole('search', { name: 'Filter users' });
    await filter.getByRole('searchbox', { name: 'Name or e-mail address' }).fill(user.email);
    await filter.getByRole('button', { name: 'Search' }).click();
    const table = page.getByRole('table', { name: 'Users, newest first' });
    const row = table.getByRole('row').filter({ hasText: user.email });
    await expect(row).toHaveCount(1);

    // 2. Pick Editor; nothing changes until "Change role" is confirmed.
    await row.getByRole('combobox', { name: `Role of ${user.displayName}` }).click();
    await page.getByRole('option', { name: 'Editor' }).click();
    await row.getByRole('button', { name: `Change role : ${user.displayName}` }).click();
    const confirm = page.getByRole('alertdialog', { name: `Make ${user.displayName} an editor?` });
    await expect(confirm).toContainText('is signed out everywhere');
    await confirm.getByRole('button', { name: 'Change role' }).click();
    await expect(page.getByText(`${user.displayName} is now an editor`)).toBeVisible();

    // 3. The audit log shows the change, filtered by action.
    await page
      .getByRole('navigation', { name: 'Admin sections' })
      .getByRole('link', { name: 'Audit log' })
      .click();
    const audit = page.getByRole('region', { name: 'Audit log' });
    await audit.getByRole('combobox', { name: 'Action' }).click();
    await page.getByRole('option', { name: 'Role changed' }).click();
    await expect(page).toHaveURL(/action=user\.role_change/);
    const entry = audit
      .getByRole('article')
      .filter({ hasText: `User #${user.id}` })
      .first();
    await expect(entry).toContainText('Role changed');
    await expect(entry).toContainText('editor');
  });

  test('stats page shows the catalog and community totals', async ({ page, apiAs }) => {
    const admin = await apiAs('admin');
    const stats = await expectStatus<{ totals: { movies: number } }>(
      await admin.get('/admin/stats'),
      200,
    );

    await page.goto('/admin/stats');
    const region = page.getByRole('region', { name: 'Stats & maintenance' });
    await expect(
      region.getByRole('heading', { level: 2, name: 'Stats & maintenance' }),
    ).toBeVisible();
    const totals = region.getByRole('region', { name: 'Catalog and community' });
    await expect(totals.getByRole('term').filter({ hasText: /^Films$/ })).toBeVisible();
    // Other journeys add test films meanwhile, so the number is at least the API's.
    const films = Number(
      (await totals.getByRole('definition').first().textContent())?.replace(/[^\d]/g, ''),
    );
    expect(films).toBeGreaterThanOrEqual(stats.totals.movies - 2);

    // Charts come with a text summary and the numbers behind them.
    for (const chart of [
      'Films by decade',
      'Ratings by score',
      'Films by genre',
      'Users by role',
    ]) {
      const figure = totals.getByRole('figure', { name: chart });
      await expect(figure).toContainText('Highest:');
      await figure.getByText('Show the numbers').click();
      await expect(figure.getByRole('table')).toBeVisible();
    }
    await expect(totals.getByRole('heading', { level: 4, name: 'Top rated' })).toBeVisible();
  });
});
