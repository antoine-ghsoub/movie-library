import { uniqueSuffix, type Api } from '../support/api';
import { storageStatePath } from '../support/env';
import { expect, test } from '../support/fixtures';

/*
 * The movie form with the people picker, and delete with confirmation, undo and restore. Films
 * are 1950 test dramas with unique titles, deleted at the end, so other journeys never see them.
 */

const POSTER = 'https://upload.wikimedia.org/wikipedia/commons/a/a6/E2E_test_poster.jpg';

async function createTestFilm(editor: Api, title: string): Promise<number> {
  const response = await editor.post('/movies', {
    title,
    year: 1950,
    overview: 'Deleted and restored by the end-to-end suite.',
    genreSlugs: ['drama'],
    directors: [{ name: `E2E Director ${uniqueSuffix()}` }],
    cast: [],
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: number }).id;
}

test.describe('editor', () => {
  test.use({ storageState: storageStatePath('editor') });

  test('creates and edits a film with the people picker', async ({ page, apiAs }) => {
    const title = `E2E UI Film ${uniqueSuffix()}`;
    const director = `E2E UI Director ${uniqueSuffix()}`;

    // 1. The header's "Add film" opens the form.
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Add film' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Add a film' })).toBeVisible();
    await expect(page).toHaveTitle('Add a film · Movie Library');

    // 2. Validation: an out-of-range year is reported on the field and in the summary.
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
    const year = main.getByRole('textbox', { name: 'Release year' });
    await year.fill('1700');
    await main
      .getByRole('textbox', { name: 'Summary' })
      .fill('A projectionist keeps an old cinema running.');
    await main.getByRole('button', { name: 'Add film' }).click();
    await expect(page.getByText('There is a problem')).toBeVisible();
    await expect(year).toHaveAttribute('aria-invalid', 'true');

    // 3. Genres, a poster on Wikimedia, and a new director through the people picker.
    await year.fill('1950');
    await main
      .getByRole('group', { name: 'Genres' })
      .getByRole('checkbox', { name: 'Drama' })
      .check();
    await main.getByRole('textbox', { name: 'Poster image address (optional)' }).fill(POSTER);
    const directors = main.getByRole('group', { name: 'Directors' });
    await directors.getByRole('button', { name: 'Add a director' }).click();
    const picker = page.getByRole('dialog', { name: 'Add a director' });
    await picker.getByRole('combobox').fill(director);
    await expect(picker.getByRole('status')).toHaveText('Nobody in the catalog matches.');
    // The highlighted suggestion is picked with Enter, as cmdk intends.
    await expect(
      picker.getByRole('option', { name: `Add “${director}” as a new person` }),
    ).toHaveAttribute('aria-selected', 'true');
    await picker.getByRole('combobox').press('Enter');
    await expect(directors.getByText(director)).toBeVisible();
    await expect(directors.getByRole('button', { name: `Remove ${director}` })).toBeVisible();
    await main.getByRole('button', { name: 'Add film' }).click();

    // 4. Lands on the new film's page, with a toast.
    await expect(page.getByText(`“${title}” is now in the catalog.`)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: director })).toBeVisible();
    const id = Number(new URL(page.url()).pathname.split('/').pop());
    expect(id).toBeGreaterThan(0);

    // 5. Edit: change the title and save.
    await page.getByRole('link', { name: `Edit ${title}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Edit “${title}”` })).toBeVisible();
    const titleField = page.getByRole('main').getByRole('textbox', { name: 'Title', exact: true });
    await expect(titleField).toHaveValue(title);
    await titleField.fill(`${title} (Cut)`);
    await page.getByRole('main').getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(`Saved your changes to “${title} (Cut)”.`)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: `${title} (Cut)` })).toBeVisible();

    const editor = await apiAs('editor');
    expect((await editor.delete(`/movies/${id}`)).status()).toBe(204);
  });

  test('an editor deletes a film after confirming and is sent to the catalog', async ({
    page,
    apiAs,
  }) => {
    const title = `E2E UI Delete ${uniqueSuffix()}`;
    const id = await createTestFilm(await apiAs('editor'), title);

    await page.goto(`/movies/${id}`);
    await page.getByRole('button', { name: `Delete ${title}` }).click();
    const confirm = page.getByRole('alertdialog', { name: `Delete ${title}?` });
    await confirm.getByRole('button', { name: 'Delete film' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByText(`“${title}” was deleted.`)).toBeVisible();
    await expect(page.getByText('An admin can restore it.', { exact: true })).toBeVisible();
    await page.goto(`/movies/${id}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'This film is not in the catalog' }),
    ).toBeVisible();

    // An admin brings it back, which leaves the catalog as it was.
    const admin = await apiAs('admin');
    expect((await admin.post(`/movies/${id}/restore`)).status()).toBe(200);
    expect((await admin.delete(`/movies/${id}`)).status()).toBe(204);
  });
});

test.describe('admin', () => {
  test.use({ storageState: storageStatePath('admin') });

  test('delete, undo from the toast, then delete and restore', async ({ page, apiAs }) => {
    const title = `E2E UI Undo ${uniqueSuffix()}`;
    const id = await createTestFilm(await apiAs('editor'), title);

    // 1. Delete: the admin stays on the page, which shows the film as deleted.
    await page.goto(`/movies/${id}`);
    await page.getByRole('button', { name: `Delete ${title}` }).click();
    await page
      .getByRole('alertdialog', { name: `Delete ${title}?` })
      .getByRole('button', { name: 'Delete film' })
      .click();
    await expect(page.getByText('Deleted: hidden from the catalog.')).toBeVisible();

    // 2. Undo in the toast restores it; focus goes to Edit.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByText(`“${title}” is back in the catalog.`)).toBeVisible();
    await expect(page.getByRole('link', { name: `Edit ${title}` })).toBeFocused();

    // 3. Delete again and use the lasting Restore button instead.
    await page.getByRole('button', { name: `Delete ${title}` }).click();
    await page
      .getByRole('alertdialog', { name: `Delete ${title}?` })
      .getByRole('button', { name: 'Delete film' })
      .click();
    await expect(page.getByRole('button', { name: `Restore ${title}` })).toBeFocused();
    await page.getByRole('button', { name: `Restore ${title}` }).click();
    await expect(page.getByRole('link', { name: `Edit ${title}` })).toBeFocused();

    const admin = await apiAs('admin');
    expect((await admin.delete(`/movies/${id}`)).status()).toBe(204);
  });
});
