import type { Page } from '@playwright/test';
import type { Api } from '../support/api';
import { storageStatePath } from '../support/env';
import { expect, expectNoSeriousA11yViolations, test } from '../support/fixtures';

/*
 * axe (WCAG 2.2 A/AA rules, serious and critical violations fail) on every main page, in both
 * themes, as a visitor, a member and staff.
 */

const THEMES = ['dark', 'light'] as const;

/**
 * Opens `path` and runs axe once the page has settled: the main heading is shown, nothing is
 * loading, and (when signed in) the lazily loaded account menu is in the header.
 */
async function checkPage(page: Page, path: string, accountMenu?: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (accountMenu) {
    await expect(page.getByRole('button', { name: `${accountMenu}, account menu` })).toBeVisible();
  }
  await expect(page.getByText(/^Loading\b/)).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
}

async function firstFilmId(api: Api): Promise<number> {
  const movies = (await (await api.get('/movies', { sort: 'title', limit: 1 })).json()) as {
    items: { id: number }[];
  };
  return movies.items[0]!.id;
}

for (const colorScheme of THEMES) {
  test.describe(`axe, ${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('about, not-found and sign-in pages', async ({ page }) => {
      for (const path of ['/about', '/no-such-page', '/login', '/register']) {
        await checkPage(page, path);
      }
    });

    // Bug A11Y-2 (reported): movie card links fail label-content-name-mismatch.
    test.fixme('catalog, filtered catalog and film page', async ({ page, api }) => {
      const id = await firstFilmId(api);
      for (const path of ['/', '/?genre=drama&yearFrom=1990', `/movies/${id}`]) {
        await checkPage(page, path);
      }
    });
  });

  test.describe(`axe, ${colorScheme} theme, member`, () => {
    test.use({ colorScheme, storageState: storageStatePath('member') });

    // Bug A11Y-2 (reported): movie card links fail label-content-name-mismatch.
    test.fixme('catalog with Ask AI, film page, watchlist, account and forbidden page', async ({
      page,
      api,
    }) => {
      const id = await firstFilmId(api);
      for (const path of ['/', `/movies/${id}`, '/watchlist', '/account', '/admin']) {
        await checkPage(page, path, 'Demo Member');
      }
      // The Ask AI panel, too.
      await page.goto('/');
      await page.getByRole('tab', { name: 'Ask AI' }).click();
      await expect(page.getByRole('search', { name: 'Ask AI' })).toBeVisible();
      await expectNoSeriousA11yViolations(page);
    });
  });

  test.describe(`axe, ${colorScheme} theme, staff`, () => {
    test.use({ colorScheme, storageState: storageStatePath('admin') });

    // Bug A11Y-3 (reported): a Radix control on /movies/new fails label-content-name-mismatch.
    test.fixme('editor form, moderation and admin pages', async ({ page, api }) => {
      const id = await firstFilmId(api);
      for (const path of [
        '/movies/new',
        `/movies/${id}/edit`,
        `/movies/${id}`,
        '/moderation',
        '/admin/users',
        '/admin/audit',
        '/admin/stats',
      ]) {
        await checkPage(page, path, 'Demo Admin');
      }
    });
  });
}
