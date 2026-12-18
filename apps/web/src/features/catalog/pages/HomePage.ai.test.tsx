import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { testUsers } from '@/test/fixtures';
import { renderWithProviders, type RenderOptions } from '@/test/render';
import { server } from '@/test/server';
import { makeMovies, movieListHandler } from '../testing/catalog-fakes';
import { HomePage } from './HomePage';

// The real panel belongs to the ai-search feature; this one calls the frozen props directly.
vi.mock('@/features/ai-search', async () => {
  const { FakeAskAiPanel } = await import('../testing/FakeAskAiPanel');
  return { AskAiPanel: FakeAskAiPanel };
});

// Whole-page tests: slow in jsdom, more so when every suite runs at once.
vi.setConfig({ testTimeout: 15_000 });

function sorted(params: URLSearchParams): string {
  const copy = new URLSearchParams(params);
  copy.sort();
  return copy.toString();
}

function renderHome(options: Omit<RenderOptions, 'path'> = {}) {
  const requests: URLSearchParams[] = [];
  server.use(movieListHandler(makeMovies(30), requests));
  const view = renderWithProviders(<HomePage />, { path: '/', ...options });
  return { ...view, requests };
}

async function openAskAi(userEvent: ReturnType<typeof renderHome>['userEvent']) {
  await screen.findByRole('heading', { level: 2, name: '30 films' });
  await userEvent.click(screen.getByRole('tab', { name: 'Ask AI' }));
}

describe('Ask AI on the catalog', () => {
  it.each([
    ['anonymous visitors', null, true],
    ['members when the server has no AI', testUsers.member, false],
  ])('is not offered to %s', async (_who, user, aiEnabled) => {
    renderHome({ user, meta: { aiEnabled } });
    await screen.findByRole('heading', { level: 2, name: '30 films' });

    expect(screen.queryByRole('tab', { name: 'Ask AI' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search films' })).toBeInTheDocument();
  });

  it('writes the filters to the URL and explains them until dismissed', async () => {
    const { userEvent, router, requests } = renderHome({ user: testUsers.member });
    await openAskAi(userEvent);

    await userEvent.click(screen.getByRole('button', { name: 'AI answers with filters' }));

    await waitFor(() =>
      expect(router.state.location.search).toBe(
        '?genre=science-fiction&yearFrom=1990&yearTo=1999&runtimeMax=120',
      ),
    );
    expect(router.state.historyAction).toBe('PUSH');
    await waitFor(() =>
      expect(requests.map(sorted).at(-1)).toBe(
        'genre=science-fiction&limit=24&runtimeMax=120&yearFrom=1990&yearTo=1999',
      ),
    );
    expect(
      screen.getByText('Science fiction from 1990 to 1999, at most 120 minutes.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss note' }));

    expect(screen.queryByText(/Science fiction from 1990/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '30 films' })).toHaveFocus();
  });

  it('hides the explanation once the filters change', async () => {
    const { userEvent, router } = renderHome({ user: testUsers.member });
    await openAskAi(userEvent);
    await userEvent.click(screen.getByRole('button', { name: 'AI answers with filters' }));
    await screen.findByText(/Science fiction from 1990/);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove filter: Up to 120 min' }),
    );

    await waitFor(() =>
      expect(router.state.location.search).toBe('?genre=science-fiction&yearFrom=1990&yearTo=1999'),
    );
    expect(screen.queryByText(/Science fiction from 1990/)).not.toBeInTheDocument();
  });

  it('falls back to a plain search and says why', async () => {
    const { userEvent, router, requests } = renderHome({
      user: testUsers.member,
      route: '/?genre=drama',
    });
    await openAskAi(userEvent);

    await userEvent.click(screen.getByRole('button', { name: 'AI times out' }));

    await waitFor(() => expect(router.state.location.search).toBe('?q=space+opera'));
    await waitFor(() => expect(requests.map(sorted).at(-1)).toBe('limit=24&q=space+opera'));
    expect(
      screen.getByText(
        'The AI took too long to answer. Showing plain search results for “space opera” instead.',
      ),
    ).toBeInTheDocument();
  });

  it('tells a rate-limited user how long to wait', async () => {
    const { userEvent } = renderHome({ user: testUsers.member });
    await openAskAi(userEvent);

    await userEvent.click(screen.getByRole('button', { name: 'AI rate limited' }));

    expect(await screen.findByText(/You can ask again in 2 minutes\.$/)).toBeInTheDocument();
  });
});
