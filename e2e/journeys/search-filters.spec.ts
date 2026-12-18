import { expect, test } from '../support/fixtures';

/*
 * Search, filters, chips and sort. Everything lives in the URL, so Back undoes a change and a
 * shared link reproduces the view. Counts come from the API, never from fixed numbers.
 */

interface MoviePage {
  items: { id: number; title: string; year: number }[];
  total: number;
}

// Drama totals can move by one while the editor journeys add and delete a test drama.
const ANY_COUNT = /^\d+ films?$/;

function films(total: number): string {
  return total === 1 ? '1 film' : `${total} films`;
}

test('search by title, then clear the search', async ({ page, api }) => {
  const target = (await (
    await api.get('/movies', { sort: 'title', limit: 30 })
  ).json()) as MoviePage;
  // A one-word title from the seed, so the search has an obvious best match.
  const movie = target.items.find((item) => /^[A-Za-z]{5,}$/.test(item.title)) ?? target.items[0]!;
  const expected = (await (await api.get('/movies', { q: movie.title })).json()) as MoviePage;

  await page.goto('/');
  const search = page.getByRole('search', { name: 'Catalog' });
  await search.getByRole('searchbox', { name: 'Search films' }).fill(movie.title);

  // The search runs after a pause in typing and is written to the URL.
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(movie.title)}`));
  const results = page.getByRole('region', { name: films(expected.total) });
  await expect(results).toBeVisible();
  await expect(results.getByRole('combobox', { name: 'Sort' })).toHaveText('Best match');
  await expect(results.getByRole('link', { name: movie.title, exact: true }).first()).toBeVisible();

  // Clearing goes back to the whole catalog.
  await search.getByRole('button', { name: 'Clear search' }).click();
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(search.getByRole('searchbox', { name: 'Search films' })).toBeFocused();
});

test('a search with no match shows the empty state', async ({ page }) => {
  await page.goto('/?q=zzqxnomatchzz');
  await expect(page.getByRole('heading', { level: 3, name: 'No films match' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).first().click();
  await expect(page).toHaveURL('/');
});

test('filters become chips; removing a chip and Back undo them', async ({ page, api }) => {
  // Test films are from 1950, so this count is stable.
  const dramaSince1990 = (await (
    await api.get('/movies', { genre: ['drama'], yearFrom: 1990 })
  ).json()) as MoviePage;

  await page.goto('/');
  const filters = page.getByRole('region', { name: 'Filters' });

  // 1. A genre checkbox applies at once.
  await filters
    .getByRole('group', { name: 'Genre' })
    .getByRole('checkbox', { name: /^Drama \(\d+\)$/ })
    .click();
  await expect(page).toHaveURL(/[?&]genre=drama/);
  await expect(filters.getByRole('checkbox', { name: /^Drama \(\d+\)$/ })).toBeChecked();
  await expect(page.getByRole('region', { name: ANY_COUNT })).toBeVisible();

  // 2. A year applies on Enter.
  const from = filters.getByRole('group', { name: 'Release year' }).getByRole('textbox', {
    name: 'From year',
  });
  await from.fill('1990');
  await from.press('Enter');
  await expect(page).toHaveURL(/genre=drama&yearFrom=1990/);
  const results = page.getByRole('region', { name: films(dramaSince1990.total) });
  await expect(results).toBeVisible();

  // 3. Both show as chips.
  const chips = results.getByRole('list', { name: 'Active filters' });
  await expect(chips.getByRole('button', { name: 'Remove filter: Drama' })).toBeVisible();
  await expect(chips.getByRole('button', { name: 'Remove filter: From 1990' })).toBeVisible();

  // 4. Removing a chip drops that filter only.
  await chips.getByRole('button', { name: 'Remove filter: From 1990' }).click();
  await expect(page).toHaveURL(/[?&]genre=drama$/);
  await expect(page.getByRole('region', { name: ANY_COUNT })).toBeVisible();

  // 5. Back brings it back; "Clear all" removes everything.
  await page.goBack();
  await expect(page).toHaveURL(/genre=drama&yearFrom=1990/);
  await expect(
    page.getByRole('list', { name: 'Active filters' }).getByRole('button', {
      name: 'Remove filter: From 1990',
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('list', { name: 'Active filters' })).toHaveCount(0);
});

test('sorting changes the order and is kept in the URL', async ({ page, api }) => {
  const newest = (await (
    await api.get('/movies', { sort: '-year', limit: 1 })
  ).json()) as MoviePage;

  await page.goto('/');
  const sort = page.getByRole('combobox', { name: 'Sort' });
  await sort.click();
  await page.getByRole('option', { name: 'Newest first' }).click();
  await expect(page).toHaveURL(/[?&]sort=-year/);
  await expect(sort).toHaveText('Newest first');

  const firstCard = page.getByRole('main').getByRole('article').first();
  await expect(
    firstCard.getByRole('link', { name: newest.items[0]!.title, exact: true }),
  ).toBeVisible();

  // A shared link opens the same view.
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Sort' })).toHaveText('Newest first');
});
