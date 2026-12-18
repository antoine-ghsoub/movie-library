import { screen, waitFor } from '@testing-library/react';
import type { HttpHandler } from 'msw';
import { describe, expect, it } from 'vitest';
import type { MovieDetail, User } from '@/api/types';
import { deferred } from '@/features/engagement/testing';
import { makeMovieDetail, makePage, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { MovieDetailPage } from './MovieDetailPage';

function renderMoviePage(
  movie: MovieDetail,
  { user = testUsers.member, handlers = [] }: { user?: User | null; handlers?: HttpHandler[] },
) {
  server.use(
    mockApi.get('/api/v1/movies/{id}', () => movie),
    mockApi.get('/api/v1/movies/{id}/reviews', () => makePage([])),
    mockApi.get('/api/v1/me/watchlist', () => makePage([])),
    ...handlers,
  );
  return renderWithProviders(<MovieDetailPage />, {
    route: `/movies/${movie.id}`,
    path: '/movies/:id',
    user,
  });
}

function watchlistButton() {
  return screen.findByRole('button', { name: 'Watchlist' });
}

describe('watchlist button', () => {
  it('adds the film at once and keeps it added when the server agrees', async () => {
    const gate = deferred();
    const added: string[] = [];
    const { userEvent, queryClient } = renderMoviePage(
      makeMovieDetail({ id: 42, inWatchlist: false }),
      {
        handlers: [
          mockApi.put(
            '/api/v1/me/watchlist/{movieId}',
            async ({ request }) => {
              added.push(new URL(request.url).pathname);
              await gate.promise;
            },
            { status: 204 },
          ),
        ],
      },
    );
    const button = await watchlistButton();
    expect(button).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(button);

    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveFocus();
    gate.resolve();
    await waitFor(() => expect(added).toEqual(['/api/v1/me/watchlist/42']));
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('removes the film', async () => {
    const removed: string[] = [];
    const { userEvent } = renderMoviePage(makeMovieDetail({ id: 42, inWatchlist: true }), {
      handlers: [
        mockApi.delete(
          '/api/v1/me/watchlist/{movieId}',
          ({ request }) => {
            removed.push(new URL(request.url).pathname);
          },
          { status: 204 },
        ),
      ],
    });
    const button = await watchlistButton();
    expect(button).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(button);

    expect(button).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(removed).toEqual(['/api/v1/me/watchlist/42']));
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it('goes back, with a message, when the server refuses', async () => {
    const { userEvent } = renderMoviePage(makeMovieDetail({ id: 42, inWatchlist: false }), {
      handlers: [mockApi.put('/api/v1/me/watchlist/{movieId}', () => problem(500))],
    });
    const button = await watchlistButton();

    await userEvent.click(button);

    expect(
      await screen.findByText('The film was not added to your watchlist.'),
    ).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it('ends on the last choice when clicked again before the server answers', async () => {
    const gate = deferred();
    const calls: string[] = [];
    const { userEvent, queryClient } = renderMoviePage(
      makeMovieDetail({ id: 42, inWatchlist: false }),
      {
        handlers: [
          mockApi.put(
            '/api/v1/me/watchlist/{movieId}',
            async () => {
              calls.push('PUT');
              await gate.promise;
            },
            { status: 204 },
          ),
          mockApi.delete(
            '/api/v1/me/watchlist/{movieId}',
            () => {
              calls.push('DELETE');
            },
            { status: 204 },
          ),
        ],
      },
    );
    const button = await watchlistButton();

    await userEvent.click(button);
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    gate.resolve();

    await waitFor(() => expect(calls).toEqual(['PUT', 'DELETE']));
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it('asks anonymous visitors to sign in, coming back to the film', async () => {
    renderMoviePage(makeMovieDetail({ id: 42, inWatchlist: null }), { user: null });

    const link = await screen.findByRole('link', { name: 'Watchlist: sign in to save films' });
    expect(link).toHaveAttribute('href', '/login?next=%2Fmovies%2F42');
    expect(screen.queryByRole('button', { name: 'Watchlist' })).not.toBeInTheDocument();
  });
});
