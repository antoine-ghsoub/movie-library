import { expectStatus, uniqueSuffix } from '../support/api';
import { expect, test } from '../support/fixtures';

interface MovieDetail {
  id: number;
  title: string;
  year: number;
  runtimeMinutes: number | null;
  genres: { slug: string }[];
  directors: { id: number; name: string }[];
  cast: { id: number; name: string }[];
  deletedAt: string | null;
}
interface AuditEntry {
  action: string;
  entityType: string;
  entityId: number | null;
  actor: { displayName: string } | null;
  diff: Record<string, { from: unknown; to: unknown }> | null;
}
interface Page<T> {
  items: T[];
  total: number;
}

function newMovie(title: string) {
  return {
    title,
    // An old year and no ratings keep it out of the first pages that parallel specs compare.
    year: 1950,
    runtimeMinutes: 101,
    overview: 'A projectionist keeps an old cinema running for one last summer.',
    genreSlugs: ['drama'],
    directors: [{ name: `E2E Director ${uniqueSuffix()}` }],
    cast: [],
  };
}

test('editor creates, edits and deletes a film; an admin restores it', async ({
  apiAs,
  api: anonymous,
}) => {
  const editor = await apiAs('editor');
  const admin = await apiAs('admin');
  const title = `E2E Film ${uniqueSuffix()}`;

  const created = await test.step('create, with a director made on the fly', async () => {
    const movie = await expectStatus<MovieDetail>(
      await editor.post('/movies', newMovie(title)),
      201,
    );
    expect(movie).toMatchObject({ title, year: 1950, runtimeMinutes: 101, deletedAt: null });
    expect(movie.genres.map((genre) => genre.slug)).toEqual(['drama']);
    expect(movie.directors).toHaveLength(1);
    // Searchable at once (the full-text index follows every change).
    const found = await expectStatus<Page<{ id: number }>>(
      await anonymous.get('/movies', { q: title }),
      200,
    );
    expect(found.items.map((item) => item.id)).toContain(movie.id);
    return movie;
  });

  await test.step('edit', async () => {
    const edited = await expectStatus<MovieDetail>(
      await editor.patch(`/movies/${created.id}`, {
        title: `${title} (Director's Cut)`,
        runtimeMinutes: 128,
        genreSlugs: ['drama', 'history'],
      }),
      200,
    );
    expect(edited).toMatchObject({ title: `${title} (Director's Cut)`, runtimeMinutes: 128 });
    expect(edited.genres.map((genre) => genre.slug).sort()).toEqual(['drama', 'history']);
    // Fields left out stay as they were.
    expect(edited.directors).toEqual(created.directors);
  });

  await test.step('server validation names the field', async () => {
    const response = await editor.patch(`/movies/${created.id}`, { year: 1700 });
    const problem = await expectStatus<{ errors?: { path: string }[] }>(response, 400);
    expect(problem.errors?.map((error) => error.path)).toContain('year');
  });

  await test.step('soft delete: gone for everyone but admins', async () => {
    expect((await editor.delete(`/movies/${created.id}`)).status()).toBe(204);
    expect((await anonymous.get(`/movies/${created.id}`)).status()).toBe(404);
    expect((await editor.get(`/movies/${created.id}`)).status()).toBe(404);
    const found = await expectStatus<Page<{ id: number }>>(
      await anonymous.get('/movies', { q: title }),
      200,
    );
    expect(found.items.map((item) => item.id)).not.toContain(created.id);

    const seenByAdmin = await expectStatus<MovieDetail>(
      await admin.get(`/movies/${created.id}`),
      200,
    );
    expect(seenByAdmin.deletedAt).not.toBeNull();
    // Only admins restore.
    expect((await editor.post(`/movies/${created.id}/restore`)).status()).toBe(403);
  });

  await test.step('admin restores it', async () => {
    const restored = await expectStatus<MovieDetail>(
      await admin.post(`/movies/${created.id}/restore`),
      200,
    );
    expect(restored.deletedAt).toBeNull();
    expect((await anonymous.get(`/movies/${created.id}`)).status()).toBe(200);
  });

  await test.step('every change is in the audit log', async () => {
    const log = await expectStatus<Page<AuditEntry>>(
      await admin.get('/admin/audit-log', { entityType: 'movie', limit: 60 }),
      200,
    );
    const actions = log.items
      .filter((entry) => entry.entityId === created.id)
      .map((entry) => `${entry.action} by ${entry.actor?.displayName}`);
    expect(actions.sort()).toEqual(
      [
        'movie.create by Demo Editor',
        'movie.update by Demo Editor',
        'movie.delete by Demo Editor',
        'movie.restore by Demo Admin',
      ].sort(),
    );
  });

  await test.step('clean up', async () => {
    expect((await editor.delete(`/movies/${created.id}`)).status()).toBe(204);
  });
});

test('members cannot change the catalog', async ({ newMember }) => {
  const { api } = await newMember('no-edit');
  expect((await api.post('/movies', newMovie(`E2E Refused ${uniqueSuffix()}`))).status()).toBe(403);
});
