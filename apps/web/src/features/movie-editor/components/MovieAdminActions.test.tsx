import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MovieDetail, User } from '@/api/types';
import { expectNoAxeViolations } from '@/test/axe';
import { makeMovieDetail, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { MovieAdminActions } from './MovieAdminActions';

/**
 * A film the API can delete and restore. Returns what the API received, in order.
 * GET /movies/42 reflects the current state, as it does for an admin.
 */
function serveFilm(start: Partial<MovieDetail> = {}) {
  let film: MovieDetail = makeMovieDetail({ id: 42, title: 'Alien', deletedAt: null, ...start });
  const calls: string[] = [];
  server.use(
    mockApi.get('/api/v1/movies/{id}', () => film),
    mockApi.delete('/api/v1/movies/{id}', ({ params }) => {
      calls.push(`DELETE ${params.id}`);
      film = { ...film, deletedAt: '2026-12-18T09:00:00.000Z' };
    }),
    mockApi.post('/api/v1/movies/{id}/restore', ({ params }) => {
      calls.push(`RESTORE ${params.id}`);
      film = { ...film, deletedAt: null };
      return film;
    }),
  );
  return calls;
}

function renderActions(user: User | null) {
  return renderWithProviders(<MovieAdminActions movieId={42} title="Alien" />, {
    route: '/movies/42',
    path: '/movies/:id',
    user,
  });
}

async function confirmDeletion(userEvent: ReturnType<typeof renderActions>['userEvent']) {
  await userEvent.click(screen.getByRole('button', { name: 'Delete Alien' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete Alien?' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete film' }));
  return dialog;
}

describe('MovieAdminActions', () => {
  it.each([
    ['members', testUsers.member],
    ['guests', null],
  ])('shows nothing to %s', (_label, user) => {
    serveFilm();
    renderActions(user);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('links to the editor', async () => {
    serveFilm();
    renderActions(testUsers.editor);

    expect(screen.getByRole('link', { name: 'Edit Alien' })).toHaveAttribute(
      'href',
      '/movies/42/edit',
    );
    await expectNoAxeViolations();
  });

  it('deletes nothing when the confirmation is cancelled', async () => {
    const calls = serveFilm();
    const { userEvent } = renderActions(testUsers.editor);

    await userEvent.click(screen.getByRole('button', { name: 'Delete Alien' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Alien?' });
    expect(dialog).toHaveTextContent('Only an admin can restore it.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Alien' })).toHaveFocus();
    expect(calls).toEqual([]);
  });

  it('takes an editor back to the catalog after deleting', async () => {
    const calls = serveFilm();
    const { userEvent, router } = renderActions(testUsers.editor);

    await confirmDeletion(userEvent);

    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(await screen.findByText('“Alien” was deleted.')).toBeInTheDocument();
    expect(screen.getByText('An admin can restore it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(calls).toEqual(['DELETE 42']);
  });

  it('keeps the confirmation open when deleting fails', async () => {
    serveFilm();
    server.use(mockApi.delete('/api/v1/movies/{id}', () => problem(503)));
    const { userEvent, router } = renderActions(testUsers.editor);

    const dialog = await confirmDeletion(userEvent);

    expect(await screen.findByText('“Alien” could not be deleted.')).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete film' })).toBeEnabled();
    expect(router.state.location.pathname).toBe('/movies/42');
  });

  it('lets an admin undo a deletion from the toast', async () => {
    const calls = serveFilm();
    const { userEvent } = renderActions(testUsers.admin);
    await screen.findByRole('link', { name: 'Edit Alien' });

    await confirmDeletion(userEvent);

    const restoreButton = await screen.findByRole('button', { name: 'Restore Alien' });
    await waitFor(() => expect(restoreButton).toHaveFocus());
    expect(screen.getByText('Deleted: hidden from the catalog.')).toBeInTheDocument();
    expect(await screen.findByText('“Alien” was deleted.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(await screen.findByText('“Alien” is back in the catalog.')).toBeInTheDocument();
    const edit = await screen.findByRole('link', { name: 'Edit Alien' });
    await waitFor(() => expect(edit).toHaveFocus());
    expect(calls).toEqual(['DELETE 42', 'RESTORE 42']);
  });

  it('lets an admin restore a film that is already deleted', async () => {
    const calls = serveFilm({ deletedAt: '2026-12-01T10:00:00.000Z' });
    const { userEvent } = renderActions(testUsers.admin);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore Alien' }));

    expect(await screen.findByRole('link', { name: 'Edit Alien' })).toBeInTheDocument();
    expect(await screen.findByText('“Alien” is back in the catalog.')).toBeInTheDocument();
    expect(calls).toEqual(['RESTORE 42']);
  });

  it('says so when restoring fails, and keeps the Restore button', async () => {
    serveFilm({ deletedAt: '2026-12-01T10:00:00.000Z' });
    server.use(mockApi.post('/api/v1/movies/{id}/restore', () => problem(503)));
    const { userEvent } = renderActions(testUsers.admin);

    await userEvent.click(await screen.findByRole('button', { name: 'Restore Alien' }));

    expect(await screen.findByText('“Alien” could not be restored.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Alien' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });
});
