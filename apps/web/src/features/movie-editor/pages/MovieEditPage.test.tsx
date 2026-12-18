import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MovieDetail, UpdateMovieInput } from '@/api/types';
import { makeMovieDetail, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { creditNames, enter, movieFormHandlers } from '../test-support';
import { MovieEditPage } from './MovieEditPage';

const bladeRunner: MovieDetail = makeMovieDetail({
  id: 42,
  title: 'Blade Runner',
  year: 1982,
  runtimeMinutes: 117,
  genres: [
    { slug: 'science-fiction', name: 'Science Fiction' },
    { slug: 'thriller', name: 'Thriller' },
  ],
  directors: [{ id: 35, name: 'Ridley Scott' }],
  cast: [
    { id: 36, name: 'Harrison Ford' },
    { id: 37, name: 'Rutger Hauer' },
  ],
  language: 'English',
  country: 'United States',
});

function renderPage(route = '/movies/42/edit') {
  return renderWithProviders(<MovieEditPage />, {
    route,
    path: '/movies/:id/edit',
    user: testUsers.editor,
  });
}

/** Answers PATCH /movies/42 like the API and records each body it received. */
function recordPatches(): UpdateMovieInput[] {
  const bodies: UpdateMovieInput[] = [];
  server.use(
    mockApi.patch('/api/v1/movies/{id}', ({ body }) => {
      bodies.push(body);
      return { ...bladeRunner, ...(body.title !== undefined && { title: body.title }) };
    }),
  );
  return bodies;
}

beforeEach(() => {
  server.use(
    ...movieFormHandlers(),
    mockApi.get('/api/v1/movies/{id}', () => bladeRunner),
  );
});

describe('editing a film', { timeout: 20_000 }, () => {
  it('starts from the film as it is', async () => {
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Edit “Blade Runner”' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Blade Runner');
    expect(screen.getByRole('textbox', { name: 'Release year' })).toHaveValue('1982');
    expect(screen.getByRole('textbox', { name: 'Runtime in minutes (optional)' })).toHaveValue(
      '117',
    );
    expect(await screen.findByRole('checkbox', { name: 'Thriller' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Drama' })).not.toBeChecked();
    expect(creditNames('Directors')).toEqual(['Ridley Scott']);
    expect(creditNames('Cast')).toEqual(['Harrison Ford', 'Rutger Hauer']);
    expect(document.title).toBe('Edit Blade Runner · Movie Library');
  });

  it('sends only the fields that changed, then shows the film', async () => {
    const bodies = recordPatches();
    const { userEvent: user, router } = renderPage();
    const title = await screen.findByRole('textbox', { name: 'Title' });

    await user.clear(title);
    await enter(user, title, 'Blade Runner: The Final Cut');
    await user.clear(screen.getByRole('textbox', { name: 'Country (optional)' }));
    await user.click(screen.getByRole('button', { name: 'Move Rutger Hauer up' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/movies/42');
    expect(bodies).toEqual([
      {
        title: 'Blade Runner: The Final Cut',
        cast: [{ id: 37 }, { id: 36 }],
        country: null,
      },
    ]);
    expect(
      await screen.findByText('Saved your changes to “Blade Runner: The Final Cut”.'),
    ).toBeInTheDocument();
  });

  it('sends nothing when nothing changed', async () => {
    const bodies = recordPatches();
    const { userEvent: user, router } = renderPage();
    await screen.findByRole('checkbox', { name: 'Thriller' });

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/movies/42');
    expect(bodies).toEqual([]);
    expect(await screen.findByText('Nothing to save: the film is unchanged.')).toBeInTheDocument();
  });

  it('explains when the film was deleted while it was being edited', async () => {
    server.use(
      mockApi.patch('/api/v1/movies/{id}', () =>
        problem(404, { detail: 'This movie does not exist.' }),
      ),
    );
    const { userEvent: user, router } = renderPage();
    const title = await screen.findByRole('textbox', { name: 'Title' });

    await enter(user, title, ' (1982)');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    const summary = await screen.findByRole('heading', { name: 'There is a problem' });
    expect(summary.parentElement).toHaveTextContent('This movie does not exist.');
    expect(router.state.location.pathname).toBe('/movies/42/edit');
  });
});

describe('a film that cannot be edited', () => {
  it('shows the not-found page for an unknown film', async () => {
    server.use(mockApi.get('/api/v1/movies/{id}', () => problem(404)));
    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'This reel is missing' }),
    ).toBeInTheDocument();
  });

  it('shows the not-found page for an id that cannot exist', async () => {
    renderPage('/movies/abc/edit');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'This reel is missing' }),
    ).toBeInTheDocument();
  });

  it('asks an admin to restore a deleted film first', async () => {
    server.use(
      mockApi.get('/api/v1/movies/{id}', () => ({
        ...bladeRunner,
        deletedAt: '2026-12-18T09:00:00.000Z',
      })),
    );
    renderPage();

    expect(await screen.findByText('This film is deleted')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the film' })).toHaveAttribute(
      'href',
      '/movies/42',
    );
    expect(screen.queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument();
  });

  it('offers a retry when the film fails to load', async () => {
    let attempts = 0;
    server.use(
      mockApi.get('/api/v1/movies/{id}', () => {
        attempts += 1;
        return attempts === 1 ? problem(503) : bladeRunner;
      }),
    );
    const { userEvent: user } = renderPage();

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Blade Runner');
  });
});
