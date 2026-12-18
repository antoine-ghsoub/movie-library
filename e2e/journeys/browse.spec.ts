import { expect, test } from '../support/fixtures';

/* Browsing the catalog: the first page of cards, then "Load more films". */

interface MoviePage {
  items: { id: number; title: string; year: number }[];
  total: number;
}

test('browse the catalog and load more films', async ({ page, api, pageIssues }) => {
  const first = (await (
    await api.get('/movies', { sort: 'title', limit: 24 })
  ).json()) as MoviePage;

  // Title order: popularity shifts while other tests rate films.
  await page.goto('/?sort=title');
  await expect(page.getByRole('heading', { level: 1, name: 'Browse the catalog' })).toBeVisible();
  await expect(page).toHaveTitle(/Movie Library/);

  // 1. The results are counted in a heading and announced in a status (the total can move by one
  // while the editor journeys add a test film).
  const results = page.getByRole('region', { name: /^\d+ films$/ });
  await expect(results).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^\d+ films found$/ })).toBeVisible();
  await expect(results.getByRole('combobox', { name: 'Sort' })).toHaveText('Title (A–Z)');

  // 2. One card per film, in the API's order: a link to the film and its poster.
  const cards = results.getByRole('listitem').filter({ has: page.getByRole('article') });
  await expect(cards).toHaveCount(24);
  const firstCard = cards.first();
  await expect(
    firstCard.getByRole('link', { name: first.items[0]!.title, exact: true }),
  ).toHaveAttribute('href', `/movies/${first.items[0]!.id}`);
  await expect(
    firstCard.getByRole('img', { name: `Poster for ${first.items[0]!.title}` }),
  ).toBeVisible();

  // 3. "Load more films" appends the next page below; the first cards stay.
  await results.getByRole('button', { name: 'Load more films' }).click();
  await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(48);
  await expect(
    cards.first().getByRole('link', { name: first.items[0]!.title, exact: true }),
  ).toBeVisible();
  const second = (await (
    await api.get('/movies', {
      sort: 'title',
      limit: 24,
      cursor: (first as MoviePage & { nextCursor: string }).nextCursor,
    })
  ).json()) as MoviePage;
  await expect(
    cards.nth(24).getByRole('link', { name: second.items[0]!.title, exact: true }),
  ).toBeVisible();
  pageIssues.expectNone();
});
