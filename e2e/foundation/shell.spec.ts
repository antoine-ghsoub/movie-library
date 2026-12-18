import { API } from '../support/api';
import { expect, test } from '../support/fixtures';

test.describe('app shell', () => {
  test('loads with no console errors and no failed requests', async ({ page, pageIssues }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(/Movie Library$/);
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

    pageIssues.expectNone();
  });

  test('skip link is the first stop and moves focus to the main content', async ({ page }) => {
    await page.goto('/about');
    await expect(
      page.getByRole('heading', { level: 1, name: 'About Movie Library' }),
    ).toBeVisible();

    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeInViewport();

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    await expect(page.getByRole('main')).toBeFocused();
  });

  test('header navigation moves between pages and focuses the new heading', async ({ page }) => {
    await page.goto('/');
    const banner = page.getByRole('banner');

    await banner.getByRole('link', { name: 'About & credits' }).click();
    await expect(page).toHaveURL('/about');
    const heading = page.getByRole('heading', { level: 1, name: 'About Movie Library' });
    await expect(heading).toBeFocused();
    await expect(page).toHaveTitle('About & credits · Movie Library');

    const browse = page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Browse' });
    await expect(browse).not.toHaveAttribute('aria-current', 'page');
    await browse.click();
    await expect(page).toHaveURL('/');
    await expect(browse).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

    // The wordmark links home too.
    await page.goto('/about');
    await banner.getByRole('link', { name: 'Movie Library' }).click();
    await expect(page).toHaveURL('/');
  });

  test('theme toggle switches the theme and the choice survives a reload', async ({ page }) => {
    // The browser prefers dark (playwright.config.ts), so the app starts dark.
    await page.goto('/about');
    const html = page.locator('html');
    const toggle = page.getByRole('button', { name: 'Dark theme' });
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(html).not.toHaveClass(/\bdark\b/);

    await page.reload();
    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(page.getByRole('button', { name: 'Dark theme' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await page.getByRole('button', { name: 'Dark theme' }).click();
    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);
  });

  test('about page shows the credits and the running version', async ({ page, api }) => {
    const meta = (await (await api.get('/meta')).json()) as { version: string; gitSha: string };

    await page.goto('/about');
    await expect(page.getByRole('heading', { level: 2, name: 'Credits' })).toBeVisible();
    await expect(page.getByText(/Film data from Wikidata \(CC0\)/)).toBeVisible();

    const version = page.getByRole('region', { name: 'Version' });
    const expectedVersion = meta.version === 'unknown' ? 'Development build' : meta.version;
    await expect(version.getByRole('definition').first()).toHaveText(expectedVersion);
    if (meta.gitSha !== 'unknown') {
      await expect(version.getByRole('definition').nth(1)).toHaveText(meta.gitSha.slice(0, 7));
    }
  });

  test('unknown route shows the not-found page', async ({ page }) => {
    const response = await page.goto('/no-such-page/at/all');
    // The SPA fallback serves index.html; the app then renders its own 404 page.
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'This reel is missing' }),
    ).toBeVisible();
    await expect(page.getByText('Error 404')).toBeVisible();
    await expect(page).toHaveTitle('Page not found · Movie Library');

    await page.getByRole('link', { name: 'Browse the catalog' }).click();
    await expect(page).toHaveURL('/');
  });

  test('a direct load of a deep link works (SPA fallback)', async ({ page, api }) => {
    const movies = (await (await api.get('/movies', { limit: 1 })).json()) as {
      items: { id: number }[];
    };
    const id = movies.items[0]!.id;

    const response = await page.goto(`/movies/${id}`);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-type']).toMatch(/^text\/html/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'This reel is missing' })).toHaveCount(0);
  });

  test('unknown API paths answer a JSON 404, not the SPA', async ({ request }) => {
    const response = await request.get(`${API}/does-not-exist`);
    expect(response.status()).toBe(404);
    expect(response.headers()['content-type']).toMatch(/^application\/problem\+json/);
  });
});
