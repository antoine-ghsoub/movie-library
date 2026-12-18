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

// Every film starts at 8.1 from 12 ratings (the fixture's defaults).
function renderMoviePage(
  movie: MovieDetail,
  { user = testUsers.member, handlers = [] }: { user?: User | null; handlers?: HttpHandler[] },
) {
  server.use(
    mockApi.get('/api/v1/movies/{id}', () => movie),
    mockApi.get('/api/v1/movies/{id}/reviews', () => makePage([])),
    ...handlers,
  );
  return renderWithProviders(<MovieDetailPage />, {
    route: `/movies/${movie.id}`,
    path: '/movies/:id',
    user,
  });
}

function aggregate(name: string) {
  return screen.findByRole('img', { name });
}

describe('your rating', () => {
  it('saves a score, showing the new average at once and the server’s once it answers', async () => {
    const gate = deferred();
    const requests: { path: string; body: unknown }[] = [];
    const { userEvent } = renderMoviePage(makeMovieDetail({ id: 42 }), {
      handlers: [
        mockApi.put('/api/v1/movies/{id}/rating', async ({ request, body }) => {
          requests.push({ path: new URL(request.url).pathname, body });
          await gate.promise;
          // Someone else rated meanwhile: the server's figures win.
          return { score: 7, ratingAvg: 7.9, ratingCount: 14 };
        }),
      ],
    });
    await aggregate('Rated 8.1 out of 10 from 12 ratings');

    await userEvent.click(screen.getByRole('radio', { name: '7 out of 10' }));

    expect(await aggregate('Rated 8.0 out of 10 from 13 ratings')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '7 out of 10' })).toBeChecked();
    expect(screen.getByText(/You rated it/)).toHaveTextContent('You rated it 7 out of 10.');
    gate.resolve();

    expect(await aggregate('Rated 7.9 out of 10 from 14 ratings')).toBeInTheDocument();
    expect(requests).toEqual([{ path: '/api/v1/movies/42/rating', body: { score: 7 } }]);
  });

  it('changes the score with the arrow keys', async () => {
    const bodies: unknown[] = [];
    const { userEvent } = renderMoviePage(makeMovieDetail({ id: 42, myRating: 7 }), {
      handlers: [
        mockApi.put('/api/v1/movies/{id}/rating', ({ body }) => {
          bodies.push(body);
          return { score: 8, ratingAvg: 8.2, ratingCount: 12 };
        }),
      ],
    });
    const seven = await screen.findByRole('radio', { name: '7 out of 10' });
    expect(seven).toBeChecked();

    seven.focus();
    await userEvent.keyboard('{ArrowRight}');

    expect(screen.getByRole('radio', { name: '8 out of 10' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '8 out of 10' })).toHaveFocus();
    // (8.1 × 12 − 7 + 8) / 12
    expect(await aggregate('Rated 8.2 out of 10 from 12 ratings')).toBeInTheDocument();
    await waitFor(() => expect(bodies).toEqual([{ score: 8 }]));
  });

  it('removes the score and moves focus to the line saying so', async () => {
    const gate = deferred();
    const removed: string[] = [];
    const { userEvent } = renderMoviePage(makeMovieDetail({ id: 42, myRating: 7 }), {
      handlers: [
        mockApi.delete('/api/v1/movies/{id}/rating', async ({ request }) => {
          removed.push(new URL(request.url).pathname);
          await gate.promise;
          return { ratingAvg: 8.2, ratingCount: 11 };
        }),
      ],
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Remove my rating' }));

    // (8.1 × 12 − 7) / 11
    expect(await aggregate('Rated 8.2 out of 10 from 11 ratings')).toBeInTheDocument();
    expect(screen.getByText('You have not rated this film.')).toHaveFocus();
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    gate.resolve();

    await waitFor(() => expect(removed).toEqual(['/api/v1/movies/42/rating']));
    expect(await aggregate('Rated 8.2 out of 10 from 11 ratings')).toBeInTheDocument();
  });

  it('goes back to the saved score, with a message, when saving fails', async () => {
    const { userEvent } = renderMoviePage(makeMovieDetail({ id: 42 }), {
      handlers: [mockApi.put('/api/v1/movies/{id}/rating', () => problem(500))],
    });
    await aggregate('Rated 8.1 out of 10 from 12 ratings');

    await userEvent.click(screen.getByRole('radio', { name: '7 out of 10' }));

    expect(await screen.findByText('Your rating was not saved.')).toBeInTheDocument();
    expect(await aggregate('Rated 8.1 out of 10 from 12 ratings')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '7 out of 10' })).not.toBeChecked();
    expect(screen.getByText('You have not rated this film.')).toBeInTheDocument();
  });

  it('starts the first rating of a film from zero', async () => {
    const gate = deferred();
    const { userEvent } = renderMoviePage(
      makeMovieDetail({ id: 42, ratingAvg: 0, ratingCount: 0 }),
      {
        handlers: [
          mockApi.put('/api/v1/movies/{id}/rating', async () => {
            await gate.promise;
            return { score: 9, ratingAvg: 9, ratingCount: 1 };
          }),
        ],
      },
    );
    await screen.findByText('No ratings yet');

    await userEvent.click(screen.getByRole('radio', { name: '9 out of 10' }));

    expect(await aggregate('Rated 9.0 out of 10 from 1 rating')).toBeInTheDocument();
    gate.resolve();
    expect(await aggregate('Rated 9.0 out of 10 from 1 rating')).toBeInTheDocument();
  });

  it('asks anonymous visitors to sign in, coming back to the film', async () => {
    renderMoviePage(makeMovieDetail({ id: 42 }), { user: null });

    expect(await screen.findByRole('link', { name: 'Sign in to rate' })).toHaveAttribute(
      'href',
      '/login?next=%2Fmovies%2F42',
    );
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});
