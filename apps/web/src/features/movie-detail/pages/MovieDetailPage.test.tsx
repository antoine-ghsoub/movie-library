import { screen, within } from '@testing-library/react';
import type { HttpHandler } from 'msw';
import { describe, expect, it } from 'vitest';
import type { MovieDetail, User } from '@/api/types';
import { expectNoAxeViolations } from '@/test/axe';
import { makeMovieDetail, makePage, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { MovieDetailPage } from './MovieDetailPage';

interface MoviePageOptions {
  movie?: MovieDetail;
  user?: User | null;
  route?: string;
  /** Handlers that take precedence over the film and its (empty) reviews. */
  overrides?: HttpHandler[];
}

function renderMoviePage({
  movie = makeMovieDetail({ id: 42 }),
  user = null,
  route = '/movies/42',
  overrides = [],
}: MoviePageOptions = {}) {
  const requested: string[] = [];
  server.use(
    mockApi.get('/api/v1/movies/{id}', ({ params }) => {
      requested.push(`movie ${params.id}`);
      return movie;
    }),
    mockApi.get('/api/v1/movies/{id}/reviews', ({ params }) => {
      requested.push(`reviews ${params.id}`);
      return makePage([]);
    }),
  );
  server.use(...overrides);
  const view = renderWithProviders(<MovieDetailPage />, { route, path: '/movies/:id', user });
  return { ...view, requested };
}

function heading(name: string) {
  return screen.findByRole('heading', { level: 1, name });
}

describe('movie detail page', () => {
  it('shows the film with its facts, credits and summary', async () => {
    renderMoviePage();

    await heading('Blade Runner');
    expect(document.title).toBe('Blade Runner (1982) · Movie Library');
    expect(screen.getByRole('img', { name: 'Poster for Blade Runner' })).toBeInTheDocument();
    expect(screen.getByText('1 h 57 min')).toBeInTheDocument();
    expect(screen.getByText('English')).toBeInTheDocument();
    expect(screen.getByText('United States')).toBeInTheDocument();
    expect(screen.getByText(/In 2019 Los Angeles/)).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Rated 8.1 out of 10 from 12 ratings' }),
    ).toBeInTheDocument();
  });

  it('links genres, directors and cast to the filtered catalog', async () => {
    renderMoviePage();
    await heading('Blade Runner');

    const genres = screen.getByRole('list', { name: 'Genres' });
    expect(within(genres).getByRole('link', { name: 'Science Fiction' })).toHaveAttribute(
      'href',
      '/?genre=science-fiction',
    );
    expect(screen.getByRole('link', { name: 'Ridley Scott' })).toHaveAttribute(
      'href',
      '/?person=31',
    );
    expect(screen.getByRole('link', { name: 'Harrison Ford' })).toHaveAttribute(
      'href',
      '/?person=32',
    );
  });

  it('credits Wikipedia for the summary and names the poster licence', async () => {
    renderMoviePage();
    await heading('Blade Runner');

    expect(screen.getByRole('link', { name: 'Source: Wikipedia' })).toHaveAttribute(
      'href',
      'https://en.wikipedia.org/wiki/Blade_Runner',
    );
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by-sa/4.0/',
    );
    expect(screen.getByText(/non-free image, shown under fair use/)).toBeInTheDocument();
  });

  it('names no licence when the poster is generated', async () => {
    renderMoviePage({ movie: makeMovieDetail({ id: 42, posterUrl: null, posterLicense: null }) });
    await heading('Blade Runner');

    expect(screen.queryByText(/^Poster:/)).not.toBeInTheDocument();
  });

  it('says "No ratings yet" before the first rating', async () => {
    renderMoviePage({ movie: makeMovieDetail({ id: 42, ratingAvg: 0, ratingCount: 0 }) });
    await heading('Blade Runner');

    expect(screen.getByText('No ratings yet')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /^Rated/ })).not.toBeInTheDocument();
  });

  it('shows the original title when it differs', async () => {
    renderMoviePage({
      movie: makeMovieDetail({
        id: 42,
        title: 'Spirited Away',
        year: 2001,
        originalTitle: 'Sen to Chihiro no kamikakushi',
      }),
    });
    await heading('Spirited Away');

    expect(screen.getByText('Original title: Sen to Chihiro no kamikakushi')).toBeInTheDocument();
  });

  it('shows the not-found page when the API has no such film', async () => {
    server.use(mockApi.get('/api/v1/movies/{id}', () => problem(404)));
    renderWithProviders(<MovieDetailPage />, { route: '/movies/999', path: '/movies/:id' });

    await heading('This film is not in the catalog');
    expect(document.title).toBe('Film not found · Movie Library');
    expect(screen.getByRole('link', { name: 'Browse the catalog' })).toHaveAttribute('href', '/');
  });

  it('shows the not-found page for an id that is not a number, without asking the API', async () => {
    const { requested } = renderMoviePage({ route: '/movies/blade-runner' });

    await heading('This film is not in the catalog');
    expect(requested).toEqual([]);
  });

  it('offers a retry when the film could not load', async () => {
    const { userEvent } = renderMoviePage({
      overrides: [mockApi.get('/api/v1/movies/{id}', () => problem(500), { once: true })],
    });

    await heading('This film could not load');
    expect(screen.getByRole('alert')).toHaveTextContent(/./);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await heading('Blade Runner')).toBeInTheDocument();
  });

  it('shows admins a banner on a deleted film and closes ratings, watchlist and reviews', async () => {
    const { requested } = renderMoviePage({
      movie: makeMovieDetail({ id: 42, deletedAt: '2026-12-01T09:00:00.000Z' }),
      user: testUsers.admin,
    });
    await heading('Blade Runner');

    expect(screen.getByRole('note')).toHaveTextContent('This film is deleted');
    expect(screen.getByRole('note')).toHaveTextContent('December 1, 2026');
    expect(screen.queryByRole('button', { name: 'Watchlist' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Your rating' })).not.toBeInTheDocument();
    expect(screen.getByText('Reviews are closed while the film is deleted.')).toBeInTheDocument();
    expect(requested).toEqual(['movie 42']);
  });

  it('gives editors the edit link, and members none', async () => {
    const { unmount } = renderMoviePage({ user: testUsers.member });
    await heading('Blade Runner');
    expect(screen.queryByRole('link', { name: 'Edit Blade Runner' })).not.toBeInTheDocument();
    unmount();

    renderMoviePage({ user: testUsers.editor });
    await heading('Blade Runner');
    expect(screen.getByRole('link', { name: 'Edit Blade Runner' })).toHaveAttribute(
      'href',
      '/movies/42/edit',
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = renderMoviePage({
      movie: makeMovieDetail({ id: 42, myRating: 8, inWatchlist: true }),
      user: testUsers.member,
    });
    await heading('Blade Runner');
    await screen.findByText('No reviews yet.');

    await expectNoAxeViolations(container);
  });
});
