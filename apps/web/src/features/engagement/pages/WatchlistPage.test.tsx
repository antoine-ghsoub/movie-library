import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoAxeViolations } from '@/test/axe';
import { makeMovieSummary, makePage, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { WatchlistPage } from './WatchlistPage';

const alien = makeMovieSummary({ id: 1, title: 'Alien', year: 1979, inWatchlist: true });
const heat = makeMovieSummary({ id: 2, title: 'Heat', year: 1995, inWatchlist: true });
const ran = makeMovieSummary({ id: 3, title: 'Ran', year: 1985, inWatchlist: true });

function renderWatchlist() {
  return renderWithProviders(<WatchlistPage />, { route: '/watchlist', user: testUsers.member });
}

/** The grid cell of one film. */
function card(title: string) {
  const cell = screen.getByText(title).closest('li');
  if (!cell) throw new Error(`No card for ${title}`);
  return within(cell);
}

describe('watchlist page', () => {
  it('lists the saved films, a page at a time', async () => {
    const cursors: (string | null)[] = [];
    server.use(
      mockApi.get('/api/v1/me/watchlist', ({ query }) => {
        cursors.push(query.get('cursor'));
        return query.get('cursor') === 'c2'
          ? makePage([ran], { total: 3 })
          : makePage([alien, heat], { nextCursor: 'c2', total: 3 });
      }),
    );
    const { userEvent } = renderWatchlist();

    expect(screen.getByRole('heading', { level: 1, name: 'Your watchlist' })).toBeInTheDocument();
    expect(await screen.findByText('3 films saved')).toBeInTheDocument();
    expect(document.title).toBe('Watchlist · Movie Library');
    expect(screen.getByRole('link', { name: /Alien/ })).toHaveAttribute('href', '/movies/1');
    expect(card('Heat').getByRole('button', { name: 'Watchlist' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Load more films' }));

    expect(await screen.findByText('Ran')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more films' })).not.toBeInTheDocument();
    expect(cursors).toEqual([null, 'c2']);
  });

  it('points to the catalog when nothing is saved', async () => {
    server.use(mockApi.get('/api/v1/me/watchlist', () => makePage([])));
    renderWatchlist();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Your watchlist is empty' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the catalog' })).toHaveAttribute('href', '/');
  });

  it('takes a removed film off the list without reloading it, and keeps focus in the grid', async () => {
    let listRequests = 0;
    const removed: string[] = [];
    server.use(
      mockApi.get('/api/v1/me/watchlist', () => {
        listRequests += 1;
        return makePage([alien, heat]);
      }),
      mockApi.delete(
        '/api/v1/me/watchlist/{movieId}',
        ({ request }) => {
          removed.push(new URL(request.url).pathname);
        },
        { status: 204 },
      ),
    );
    const { userEvent } = renderWatchlist();
    await screen.findByText('2 films saved');

    await userEvent.click(card('Alien').getByRole('button', { name: 'Watchlist' }));

    await waitFor(() => expect(screen.queryByText('Alien')).not.toBeInTheDocument());
    expect(screen.getByText('1 film saved')).toBeInTheDocument();
    expect(removed).toEqual(['/api/v1/me/watchlist/1']);
    expect(listRequests).toBe(1);
    await waitFor(() => expect(screen.getByRole('link', { name: /Heat/ })).toHaveFocus());
  });

  it('keeps the film, with a message, when removing it fails', async () => {
    server.use(
      mockApi.get('/api/v1/me/watchlist', () => makePage([alien, heat])),
      mockApi.delete('/api/v1/me/watchlist/{movieId}', () => problem(500)),
    );
    const { userEvent } = renderWatchlist();
    await screen.findByText('2 films saved');

    await userEvent.click(card('Alien').getByRole('button', { name: 'Watchlist' }));

    expect(await screen.findByText('The film is still on your watchlist.')).toBeInTheDocument();
    expect(card('Alien').getByRole('button', { name: 'Watchlist' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('2 films saved')).toBeInTheDocument();
  });

  it('offers a retry when the list could not load', async () => {
    server.use(
      mockApi.get('/api/v1/me/watchlist', () => problem(500), { once: true }),
      mockApi.get('/api/v1/me/watchlist', () => makePage([alien])),
    );
    const { userEvent } = renderWatchlist();

    expect(await screen.findByText('Your watchlist could not load')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('1 film saved')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    server.use(mockApi.get('/api/v1/me/watchlist', () => makePage([alien, heat])));
    const { container } = renderWatchlist();
    await screen.findByText('2 films saved');

    await expectNoAxeViolations(container);
  });
});
