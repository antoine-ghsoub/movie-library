import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';

/* Small screens and keyboard-only use. */

async function pageWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

test.describe('mobile, 375 px', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('the header collapses into a menu sheet', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await sheet.getByRole('link', { name: 'About & credits' }).click();
    await expect(page).toHaveURL('/about');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Nothing is wider than the screen.
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
  });

  test('browse, filters sheet and detail', async ({ page }) => {
    // 1. Cards and no horizontal scroll; the filters panel is not on the page itself.
    await page.goto('/');
    const results = page.getByRole('region', { name: /^\d+ films$/ });
    await expect(results.getByRole('article').first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Filters' })).toHaveCount(0);
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);

    // 2. Filters open in a sheet; a genre applies at once, and the sheet's button closes it.
    await results.getByRole('button', { name: 'Filters' }).click();
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await sheet.getByRole('checkbox', { name: /^Drama \(\d+\)$/ }).click();
    await expect(page).toHaveURL(/[?&]genre=drama/);
    await sheet.getByRole('button', { name: /^Show \d+ films$/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove filter: Drama' })).toBeVisible();

    // 3. The detail page fits too.
    await page.getByRole('main').getByRole('article').first().getByRole('link').first().click();
    await expect(page).toHaveURL(/\/movies\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
  });
});

test.describe('keyboard only', () => {
  test('browse → detail → rate without a mouse', async ({ page, api, signInNewMember }) => {
    await signInNewMember('keyboard');
    const first = (await (await api.get('/movies', { sort: 'title', limit: 1 })).json()) as {
      items: { title: string }[];
    };
    const title = first.items[0]!.title;

    // 1. Tab from the top of the page to the first film card's link; Enter opens it.
    await page.goto('/?sort=title');
    const firstCardLink = page
      .getByRole('main')
      .getByRole('article')
      .first()
      .getByRole('link')
      .first();
    await expect(firstCardLink).toBeVisible();
    await tabUntil(page, () => firstCardLink.evaluate((link) => link === document.activeElement));
    await page.keyboard.press('Enter');

    // 2. The film's page opens.
    await expect(page).toHaveURL(/\/movies\/\d+$/);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

    // 3. Tab into the rating group; Space picks the focused score and arrows move it.
    const rating = page.getByRole('group', { name: 'Your rating' });
    await tabUntil(page, () =>
      rating
        .getByRole('radio')
        .evaluateAll((radios) => radios.some((radio) => radio === document.activeElement)),
    );
    await page.keyboard.press('Space');
    await expect(rating.getByRole('radio', { name: '1 out of 10' })).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(rating.getByRole('radio', { name: '2 out of 10' })).toBeChecked();
    await expect(rating.getByText('You rated it 2 out of 10.')).toBeVisible();

    // 4. Its "Remove my rating" button is reachable too.
    await tabUntil(page, () =>
      rating
        .getByRole('button', { name: 'Remove my rating' })
        .evaluate((button) => button === document.activeElement),
    );
    await page.keyboard.press('Enter');
    await expect(rating.getByText('You have not rated this film.')).toBeVisible();
  });
});

/** Presses Tab until `reached` says so; fails after 80 presses. */
async function tabUntil(page: Page, reached: () => Promise<boolean>): Promise<void> {
  for (let presses = 0; presses < 80; presses++) {
    if (await reached()) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab never reached the element');
}
