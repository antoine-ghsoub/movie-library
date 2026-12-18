import type { Api } from '../support/api';
import { expect, test } from '../support/fixtures';

/*
 * Movie detail, rating, watchlist and reviews. Every journey that changes data signs a fresh
 * member in, so the demo accounts and the seeded films stay as they are.
 */

interface MovieDetail {
  id: number;
  title: string;
  year: number;
  directors: { name: string }[];
}

interface MoviePage {
  items: { id: number; title: string }[];
}

/** The first film by title (the order other tests cannot shift). */
async function firstMovie(api: Api): Promise<MovieDetail> {
  const list = (await (await api.get('/movies', { sort: 'title', limit: 1 })).json()) as MoviePage;
  return (await (await api.get(`/movies/${list.items[0]!.id}`)).json()) as MovieDetail;
}

/** A film from further down the list, so parallel tests rarely use the same one. */
async function someMovie(api: Api, offset: number): Promise<MovieDetail> {
  const list = (await (await api.get('/movies', { sort: 'title', limit: 60 })).json()) as MoviePage;
  return (await (await api.get(`/movies/${list.items[offset]!.id}`)).json()) as MovieDetail;
}

test.describe('movie detail, anonymous', () => {
  test('shows the film, its credits and its reviews', async ({ page, api, pageIssues }) => {
    const movie = await firstMovie(api);

    // 1. From the grid: the card's link opens the detail page.
    await page.goto('/?sort=title');
    await page.getByRole('link', { name: movie.title, exact: true }).first().click();
    await expect(page).toHaveURL(`/movies/${movie.id}`);
    await expect(page.getByRole('heading', { level: 1, name: movie.title })).toBeVisible();
    await expect(page).toHaveTitle(`${movie.title} (${movie.year}) · Movie Library`);

    // 2. Year, director and the reviews section with its count.
    const main = page.getByRole('main');
    await expect(
      main.getByRole('definition').filter({ hasText: String(movie.year) }),
    ).toBeVisible();
    await expect(main.getByRole('link', { name: movie.directors[0]!.name }).first()).toBeVisible();
    await expect(page.getByRole('region', { name: /^Reviews \(\d+\)$/ })).toBeVisible();

    // 3. Anonymous visitors are invited to sign in instead of rating or reviewing.
    await expect(main.getByRole('link', { name: 'Sign in to rate' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Sign in to write a review' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Watchlist' })).toHaveAttribute(
      'href',
      new RegExp(`^/login\\?next=%2Fmovies%2F${movie.id}`),
    );
    pageIssues.expectNone();
  });

  test('an unknown film shows the not-found page', async ({ page }) => {
    await page.goto('/movies/999999');
    await expect(
      page.getByRole('heading', { level: 1, name: 'This film is not in the catalog' }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Film not found · Movie Library');
  });
});

test.describe('movie detail, member', () => {
  test('rate a film, keep it across a reload, then remove the rating', async ({
    page,
    api,
    signInNewMember,
  }) => {
    const { api: member } = await signInNewMember('rate');
    const movie = await someMovie(api, 3);

    await page.goto(`/movies/${movie.id}`);
    const rating = page.getByRole('group', { name: 'Your rating' });
    await expect(rating.getByText('You have not rated this film.')).toBeVisible();
    // The radios are visually hidden; a pointer picks a score by its visible label.
    await rating.getByText('7', { exact: true }).click();
    await expect(rating.getByRole('radio', { name: '7 out of 10' })).toBeChecked();
    await expect(rating.getByText('You rated it 7 out of 10.')).toBeVisible();

    // Saved on the server: a reload shows it, and so does the API.
    await page.reload();
    await expect(rating.getByRole('radio', { name: '7 out of 10' })).toBeChecked();
    const detail = (await (await member.get(`/movies/${movie.id}`)).json()) as {
      myRating: number | null;
    };
    expect(detail.myRating).toBe(7);

    await rating.getByRole('button', { name: 'Remove my rating' }).click();
    await expect(rating.getByText('You have not rated this film.')).toBeVisible();
    await expect(rating.getByRole('radio', { checked: true })).toHaveCount(0);
  });

  test('add to the watchlist and remove it from /watchlist', async ({
    page,
    api,
    signInNewMember,
  }) => {
    await signInNewMember('watchlist');
    const movie = await someMovie(api, 5);

    // 1. A toggle button: aria-pressed carries the state, the name stays "Watchlist".
    await page.goto(`/movies/${movie.id}`);
    const toggle = page.getByRole('main').getByRole('button', { name: 'Watchlist' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    // 2. The header link to the watchlist lists it.
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Watchlist' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your watchlist' })).toBeVisible();
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: movie.title, exact: true })).toBeVisible();

    // 3. Un-pressing the toggle there removes it; the empty state follows a reload.
    await main.getByRole('button', { name: 'Watchlist' }).click();
    await expect(main.getByRole('button', { name: 'Watchlist' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.reload();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Your watchlist is empty' }),
    ).toBeVisible();
  });

  test('write, edit and delete a review', async ({ page, api, signInNewMember }) => {
    const { user } = await signInNewMember('review');
    const movie = await someMovie(api, 7);
    const text = `E2E review ${Date.now()}: a quiet, patient film with a lovely score.`;

    // 1. Write: the review appears under the author's name.
    await page.goto(`/movies/${movie.id}`);
    const reviews = page.getByRole('region', { name: /^Reviews \(\d+\)$/ });
    await reviews.getByRole('textbox', { name: 'Write a review' }).fill(text);
    await reviews.getByRole('button', { name: 'Publish review' }).click();
    await expect(page.getByText('Your review is published.')).toBeVisible();
    const mine = reviews.getByRole('article', { name: user.displayName });
    await expect(mine).toContainText(text);
    // One review per film: the form is gone.
    await expect(reviews.getByRole('textbox', { name: 'Write a review' })).toHaveCount(0);

    // 2. Edit in place.
    await mine.getByRole('button', { name: 'Edit your review' }).click();
    const editor = mine.getByRole('textbox', { name: 'Edit your review' });
    await expect(editor).toBeFocused();
    await editor.fill(`${text} Edited.`);
    await mine.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Your review is updated.')).toBeVisible();
    await expect(mine).toContainText('Edited.');

    // 3. Delete, after a confirmation dialog.
    await mine.getByRole('button', { name: 'Delete your review' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Delete your review?' });
    await confirm.getByRole('button', { name: 'Delete review' }).click();
    await expect(page.getByText('Your review is deleted.')).toBeVisible();
    await expect(reviews.getByRole('article', { name: user.displayName })).toHaveCount(0);
    await expect(reviews.getByRole('textbox', { name: 'Write a review' })).toBeVisible();
  });
});
