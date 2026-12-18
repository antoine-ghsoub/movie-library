import { screen, waitFor, within } from '@testing-library/react';
import { http, type HttpHandler } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { MovieSummary } from '@/api/types';
import { expectNoAxeViolations } from '@/test/axe';
import { testUsers } from '@/test/fixtures';
import { observedElementCount, triggerIntersection } from '@/test/mocks/intersection-observer';
import { setMediaFeatures } from '@/test/mocks/match-media';
import { apiUrl, mockApi, problem } from '@/test/msw';
import { renderWithProviders, type RenderOptions } from '@/test/render';
import { server } from '@/test/server';
import { makeMovies, movieListHandler } from '../testing/catalog-fakes';
import { HomePage } from './HomePage';

// Whole-page tests with many interactions: slow in jsdom, more so when every suite runs at once.
vi.setConfig({ testTimeout: 15_000 });

interface RenderHomeOptions extends Omit<RenderOptions, 'path'> {
  /** The catalog GET /movies pages through; 60 films by default. */
  movies?: MovieSummary[];
  /** Handlers tried before the film list, e.g. a failure. */
  handlers?: HttpHandler[];
}

function renderHome({
  movies = makeMovies(60),
  handlers = [],
  ...options
}: RenderHomeOptions = {}) {
  const requests: URLSearchParams[] = [];
  server.use(...handlers, movieListHandler(movies, requests));
  const view = renderWithProviders(<HomePage />, { path: '/', ...options });
  return { ...view, requests, movies };
}

/** A query string with its keys in order, so assertions do not depend on serialization order. */
function sorted(params: URLSearchParams): string {
  const copy = new URLSearchParams(params);
  copy.sort();
  return copy.toString();
}

const cards = () => screen.queryAllByRole('article');
const resultsHeading = (name: string | RegExp) => screen.findByRole('heading', { level: 2, name });
const loadMoreButton = () => screen.getByRole('button', { name: 'Load more films' });

describe('catalog grid', () => {
  it('shows skeletons, then the first page and the total', async () => {
    const { requests, movies } = renderHome();

    expect(screen.getByText('Loading films…')).toBeInTheDocument();
    expect(await resultsHeading('60 films')).toBeInTheDocument();

    expect(cards()).toHaveLength(24);
    expect(screen.queryByText('Loading films…')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Film 1' })).toHaveAttribute(
      'href',
      `/movies/${movies[0]?.id}`,
    );
    expect(requests.map(sorted)).toEqual(['limit=24']);
    expect(document.title).toBe('Browse · Movie Library');
  });

  it('loads the next page with the button, keeps focus there and announces it', async () => {
    const { userEvent, requests } = renderHome();
    await resultsHeading('60 films');

    const button = loadMoreButton();
    await userEvent.click(button);

    await waitFor(() => expect(cards()).toHaveLength(48));
    expect(requests.map(sorted)).toEqual(['limit=24', 'cursor=c24&limit=24']);
    const titles = cards().map((card) => within(card).getByRole('link').textContent);
    expect(new Set(titles).size).toBe(48);
    expect(button).toHaveFocus();
    expect(screen.getByText('Loaded 24 more films, 48 of 60')).toBeInTheDocument();
  });

  it('loads pages as the button scrolls into view, once each, until the last', async () => {
    const { requests } = renderHome({ movies: makeMovies(50) });
    await resultsHeading('50 films');
    await waitFor(() => expect(observedElementCount()).toBe(1));

    // Two reports in a row: the second finds the observer already switched off.
    triggerIntersection();
    triggerIntersection();
    await waitFor(() => expect(cards()).toHaveLength(48));
    await waitFor(() => expect(observedElementCount()).toBe(1));

    triggerIntersection();
    await waitFor(() => expect(cards()).toHaveLength(50));

    expect(requests.map(sorted)).toEqual([
      'limit=24',
      'cursor=c24&limit=24',
      'cursor=c48&limit=24',
    ]);
    expect(screen.queryByRole('button', { name: 'Load more films' })).not.toBeInTheDocument();
    expect(screen.getByText('That’s all 50 films.')).toBeInTheDocument();
    expect(screen.getByText('Loaded 2 more films, 50 of 50')).toBeInTheDocument();
    expect(observedElementCount()).toBe(0);
  });

  it('moves focus to the end of the list when the button loads the last page', async () => {
    const { userEvent } = renderHome({ movies: makeMovies(30) });
    await resultsHeading('30 films');

    await userEvent.click(loadMoreButton());

    expect(await screen.findByText('That’s all 30 films.')).toHaveFocus();
    expect(cards()).toHaveLength(30);
  });

  it('shows no button when everything fits on one page', async () => {
    renderHome({ movies: makeMovies(5) });
    await resultsHeading('5 films');

    expect(screen.queryByRole('button', { name: 'Load more films' })).not.toBeInTheDocument();
    expect(screen.getByText('That’s all 5 films.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '5 films' })).toBeInTheDocument();
  });

  it('says when nothing matches and clears the search and filters', async () => {
    const { userEvent, router, requests } = renderHome({
      movies: [],
      route: '/?q=zzz&genre=western',
    });

    expect(await screen.findByRole('heading', { level: 3, name: 'No films match' })).toBeVisible();
    expect(await resultsHeading('0 films')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));

    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.getByRole('heading', { level: 2, name: /films/ })).toHaveFocus();
    await waitFor(() =>
      expect(requests.map(sorted)).toEqual(['genre=western&limit=24&q=zzz', 'limit=24']),
    );
  });

  it('shows an error with a retry when the first page fails', async () => {
    const { userEvent } = renderHome({
      handlers: [mockApi.get('/api/v1/movies', () => problem(500), { once: true })],
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load the films');
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await resultsHeading('60 films')).toBeInTheDocument();
    expect(cards()).toHaveLength(24);
  });

  it('keeps the loaded films when the next page fails, and tries again on request', async () => {
    let failNextPage = true;
    const { userEvent, requests } = renderHome({
      handlers: [
        // Answers only the first next-page request; anything else falls through to the list.
        http.get(apiUrl('/api/v1/movies'), ({ request }) => {
          if (!failNextPage || !new URL(request.url).searchParams.has('cursor')) return;
          failNextPage = false;
          return problem(503);
        }),
      ],
    });
    await resultsHeading('60 films');

    await userEvent.click(loadMoreButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load more films');
    expect(cards()).toHaveLength(24);
    expect(loadMoreButton()).toHaveFocus();
    // No automatic retries while the error shows.
    expect(observedElementCount()).toBe(0);

    await userEvent.click(loadMoreButton());

    await waitFor(() => expect(cards()).toHaveLength(48));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(requests.map(sorted)).toEqual(['limit=24', 'cursor=c24&limit=24']);
  });
});

describe('search', () => {
  it('waits for a pause in typing, then puts the search in the URL in place', async () => {
    const { userEvent, router, requests } = renderHome();
    await resultsHeading('60 films');

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search films' }), 'alien');
    expect(router.state.location.search).toBe('');

    await waitFor(() => expect(router.state.location.search).toBe('?q=alien'));
    expect(router.state.historyAction).toBe('REPLACE');
    // One request for the finished word, sorted by relevance (the default, so not sent).
    await waitFor(() => expect(requests.map(sorted)).toEqual(['limit=24', 'limit=24&q=alien']));
  });

  it('searches at once on Enter', async () => {
    const { userEvent, router } = renderHome();
    await resultsHeading('60 films');

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search films' }), 'heat{Enter}');

    // Well before the typing pause would have run it.
    await waitFor(() => expect(router.state.location.search).toBe('?q=heat'), { timeout: 200 });
  });

  it('keeps a trailing space while typing on after the pause', async () => {
    const { userEvent, router } = renderHome();
    await resultsHeading('60 films');
    const box = screen.getByRole('searchbox', { name: 'Search films' });

    await userEvent.type(box, 'blade ');
    await waitFor(() => expect(router.state.location.search).toBe('?q=blade'));
    expect(box).toHaveValue('blade ');

    await userEvent.type(box, 'runner');
    await waitFor(() => expect(router.state.location.search).toBe('?q=blade+runner'));
  });

  it('clears the search and returns focus to the field', async () => {
    const { userEvent, router } = renderHome({ route: '/?q=heat&genre=crime' });
    const box = screen.getByRole('searchbox', { name: 'Search films' });
    expect(box).toHaveValue('heat');

    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    await waitFor(() => expect(router.state.location.search).toBe('?genre=crime'));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
  });

  it('follows the URL when it changes elsewhere', async () => {
    const { router } = renderHome({ route: '/?q=heat' });
    await resultsHeading('60 films');

    await router.navigate('/?q=alien');

    await waitFor(() =>
      expect(screen.getByRole('searchbox', { name: 'Search films' })).toHaveValue('alien'),
    );
  });
});

describe('sort', () => {
  async function openSort(userEvent: ReturnType<typeof renderHome>['userEvent']) {
    await userEvent.click(screen.getByRole('combobox', { name: 'Sort' }));
    return (await screen.findAllByRole('option')).map((option) => option.textContent);
  }

  it('offers every order but relevance without a search, and pushes the choice', async () => {
    const { userEvent, router, requests } = renderHome();
    await resultsHeading('60 films');
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Most popular');

    expect(await openSort(userEvent)).toEqual([
      'Most popular',
      'Title (A–Z)',
      'Oldest first',
      'Newest first',
      'Highest rated',
      'Recently added',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Newest first' }));

    await waitFor(() => expect(router.state.location.search).toBe('?sort=-year'));
    expect(router.state.historyAction).toBe('PUSH');
    await waitFor(() => expect(requests.map(sorted)).toEqual(['limit=24', 'limit=24&sort=-year']));
  });

  it('orders a search by best match by default, without sending it', async () => {
    const { userEvent, requests } = renderHome({ route: '/?q=heat' });
    await resultsHeading('60 films');

    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Best match');
    expect(await openSort(userEvent)).toContain('Best match');
    expect(requests.map(sorted)).toEqual(['limit=24&q=heat']);
  });
});

describe('filters', () => {
  const everyFilter =
    '/?genre=war&genre=drama&yearFrom=1990&yearTo=1999&runtimeMin=90&runtimeMax=150' +
    '&minRating=7&language=French&person=31';

  function chipNames() {
    const list = screen.queryByRole('list', { name: 'Active filters' });
    return list
      ? within(list)
          .getAllByRole('button')
          .map((chip) => chip.textContent)
      : [];
  }

  it('reads every filter from the URL into the request, the chips and the controls', async () => {
    const { requests } = renderHome({ route: everyFilter });
    await resultsHeading('60 films');

    expect(requests.map(sorted)).toEqual([
      'genre=drama&genre=war&language=French&limit=24&minRating=7&person=31&runtimeMax=150' +
        '&runtimeMin=90&yearFrom=1990&yearTo=1999',
    ]);
    // The person's name comes from GET /people/31.
    await waitFor(() =>
      expect(chipNames()).toEqual([
        'Drama',
        'War',
        '1990–1999',
        '90–150 min',
        'Rated 7+',
        'French',
        'With Ridley Scott',
      ]),
    );
    expect(screen.getByRole('checkbox', { name: /^Drama/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^War/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Horror/ })).not.toBeChecked();
    expect(screen.getByRole('textbox', { name: 'From year' })).toHaveValue('1990');
    expect(screen.getByRole('textbox', { name: 'To year' })).toHaveValue('1999');
    expect(screen.getByRole('textbox', { name: 'Min runtime' })).toHaveValue('90');
    expect(screen.getByRole('textbox', { name: 'Max runtime' })).toHaveValue('150');
    expect(screen.getByRole('combobox', { name: 'Minimum rating' })).toHaveTextContent(
      '7 or higher',
    );
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('French');
  });

  it('writes each control to the URL as its own history entry', async () => {
    const { userEvent, router, requests } = renderHome();
    await resultsHeading('60 films');

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Horror (20)' }));
    await waitFor(() => expect(router.state.location.search).toBe('?genre=horror'));
    expect(router.state.historyAction).toBe('PUSH');

    await userEvent.type(screen.getByRole('textbox', { name: 'From year' }), '1980');
    await userEvent.tab();
    await waitFor(() => expect(router.state.location.search).toBe('?genre=horror&yearFrom=1980'));

    await userEvent.type(screen.getByRole('textbox', { name: 'Max runtime' }), '120{Enter}');
    await waitFor(() => expect(router.state.location.search).toContain('runtimeMax=120'));

    await userEvent.click(screen.getByRole('combobox', { name: 'Minimum rating' }));
    await userEvent.click(await screen.findByRole('option', { name: '8 or higher' }));
    await waitFor(() => expect(router.state.location.search).toContain('minRating=8'));

    await userEvent.click(screen.getByRole('combobox', { name: 'Language' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Japanese (27)' }));

    await waitFor(() =>
      expect(router.state.location.search).toBe(
        '?genre=horror&yearFrom=1980&runtimeMax=120&minRating=8&language=Japanese',
      ),
    );
    await waitFor(() =>
      expect(requests.map(sorted).at(-1)).toBe(
        'genre=horror&language=Japanese&limit=24&minRating=8&runtimeMax=120&yearFrom=1980',
      ),
    );
    expect(chipNames()).toEqual(['Horror', 'From 1980', 'Up to 120 min', 'Rated 8+', 'Japanese']);

    // Back undoes one change at a time.
    await router.navigate(-1);
    await waitFor(() =>
      expect(router.state.location.search).toBe(
        '?genre=horror&yearFrom=1980&runtimeMax=120&minRating=8',
      ),
    );
  });

  it('explains a range it cannot use instead of applying it', async () => {
    const { userEvent, router } = renderHome();
    await resultsHeading('60 films');
    const to = screen.getByRole('textbox', { name: 'To year' });

    await userEvent.type(to, '1700');
    await userEvent.tab();

    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(to).toHaveAccessibleDescription(
      'Enter whole numbers from 1888 to 2100, or leave the field empty.',
    );
    expect(router.state.location.search).toBe('');
  });

  it('swaps a reversed range and shows it swapped', async () => {
    const { userEvent, router } = renderHome({ route: '/?yearTo=1970' });
    await resultsHeading('60 films');

    await userEvent.type(screen.getByRole('textbox', { name: 'From year' }), '1990{Enter}');

    await waitFor(() => expect(router.state.location.search).toBe('?yearFrom=1970&yearTo=1990'));
    expect(screen.getByRole('textbox', { name: 'From year' })).toHaveValue('1970');
    expect(screen.getByRole('textbox', { name: 'To year' })).toHaveValue('1990');
  });

  it('removes a chip, moving focus to the next one, and clears all but the search', async () => {
    const { userEvent, router } = renderHome({
      route: '/?q=heat&genre=drama&genre=war&minRating=7',
    });
    await resultsHeading('60 films');

    await userEvent.click(screen.getByRole('button', { name: 'Remove filter: Drama' }));

    await waitFor(() => expect(router.state.location.search).toBe('?q=heat&genre=war&minRating=7'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Remove filter: War' })).toHaveFocus(),
    );
    expect(screen.getByRole('checkbox', { name: /^Drama/ })).not.toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));

    await waitFor(() => expect(router.state.location.search).toBe('?q=heat'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 2, name: '60 films' })).toHaveFocus(),
    );
    expect(chipNames()).toEqual([]);
  });

  it('drops unknown and invalid parameters instead of sending them', async () => {
    const { requests } = renderHome({
      route:
        '/?utm_source=mail&genre=film-noir&genre=drama&yearFrom=abc&minRating=11&sort=relevance' +
        '&person=x&cursor=zzz&limit=500&language=',
    });
    await resultsHeading('60 films');

    expect(requests.map(sorted)).toEqual(['genre=drama&limit=24']);
    expect(chipNames()).toEqual(['Drama']);
  });
});

describe('narrow screens', () => {
  it('moves the filters into a sheet opened by "Filters (n)"', async () => {
    setMediaFeatures({ width: 360 });
    const { userEvent, router } = renderHome({ route: '/?genre=drama' });
    await resultsHeading('60 films');
    expect(screen.queryByRole('heading', { level: 2, name: 'Filters' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Filters (1)' }));
    const sheet = await screen.findByRole('dialog', { name: 'Filters' });
    await userEvent.click(within(sheet).getByRole('checkbox', { name: /^Horror/ }));

    await waitFor(() => expect(router.state.location.search).toBe('?genre=drama&genre=horror'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Show 60 films' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toHaveFocus();
  });
});

describe('roles', () => {
  it.each([
    ['an anonymous visitor', null, false],
    ['a member', testUsers.member, false],
    ['an editor', testUsers.editor, true],
    ['an admin', testUsers.admin, true],
  ])('offers "Add film" only to editors and admins: %s', async (_who, user, expected) => {
    renderHome({ user });
    await resultsHeading('60 films');

    const link = screen.queryByRole('link', { name: 'Add film' });
    if (expected) expect(link).toHaveAttribute('href', '/movies/new');
    else expect(link).not.toBeInTheDocument();
  });

  it('puts a watchlist toggle on each card for signed-in users only', async () => {
    const member = renderHome({ user: testUsers.member });
    await resultsHeading('60 films');
    expect(screen.getAllByRole('button', { name: 'Watchlist' })).toHaveLength(24);
    member.unmount();

    renderHome();
    await resultsHeading('60 films');
    expect(screen.queryByRole('button', { name: 'Watchlist' })).not.toBeInTheDocument();
  });
});

describe('returning to the list', () => {
  it('restores every loaded page from the cache after visiting a film', async () => {
    const { userEvent, router, requests } = renderHome();
    await resultsHeading('60 films');
    await userEvent.click(loadMoreButton());
    await waitFor(() => expect(cards()).toHaveLength(48));

    await userEvent.click(screen.getByRole('link', { name: 'Film 30' }));
    expect(await screen.findByText('Left the route under test')).toBeInTheDocument();
    await router.navigate(-1);

    expect(await resultsHeading('60 films')).toBeInTheDocument();
    expect(cards()).toHaveLength(48);
    expect(requests).toHaveLength(2);
  });

  it('starts at the first page when a filter change leads back to a list seen before', async () => {
    const { userEvent, requests } = renderHome();
    await resultsHeading('60 films');
    await userEvent.click(loadMoreButton());
    await waitFor(() => expect(cards()).toHaveLength(48));

    await userEvent.click(screen.getByRole('combobox', { name: 'Sort' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Title (A–Z)' }));
    await waitFor(() => expect(requests).toHaveLength(3));
    await waitFor(() => expect(cards()).toHaveLength(24));

    await userEvent.click(screen.getByRole('combobox', { name: 'Sort' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Most popular' }));

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Most popular'),
    );
    expect(cards()).toHaveLength(24);
    expect(requests.map(sorted)).toEqual([
      'limit=24',
      'cursor=c24&limit=24',
      'limit=24&sort=title',
    ]);
  });
});

describe('accessibility', () => {
  it('has no axe violations with films loaded, for an editor', async () => {
    renderHome({ user: testUsers.editor, route: '/?genre=drama&person=31' });
    await resultsHeading('60 films');
    await screen.findByRole('button', { name: 'Remove filter: With Ridley Scott' });

    await expectNoAxeViolations();
  });

  it('has no axe violations when nothing matches', async () => {
    renderHome({ movies: [], route: '/?q=zzz' });
    await screen.findByRole('heading', { level: 3, name: 'No films match' });

    await expectNoAxeViolations();
  });

  it('has no axe violations with the filter sheet open', async () => {
    setMediaFeatures({ width: 360 });
    const { userEvent } = renderHome({ route: '/?minRating=7' });
    await resultsHeading('60 films');

    await userEvent.click(screen.getByRole('button', { name: 'Filters (1)' }));
    await screen.findByRole('checkbox', { name: /^Drama/ });

    await expectNoAxeViolations();
  });
});
