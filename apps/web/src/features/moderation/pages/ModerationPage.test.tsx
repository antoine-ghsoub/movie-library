import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ModerationReview } from '@/api/types';
import { deferred, makeModerationReview } from '@/features/engagement/testing';
import { expectNoAxeViolations } from '@/test/axe';
import { makePage, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { ModerationPage } from './ModerationPage';

const first = makeModerationReview({ id: 1 });
const second = makeModerationReview({
  id: 2,
  status: 'hidden',
  movie: { id: 7, title: 'Alien' },
});

/** Serves `reviews` and records the query string of every queue request. */
function serveQueue(reviews: ModerationReview[]) {
  const queries: string[] = [];
  server.use(
    mockApi.get('/api/v1/moderation/reviews', ({ query }) => {
      queries.push(query.toString());
      return makePage(reviews);
    }),
  );
  return queries;
}

function renderQueue(route = '/moderation') {
  return renderWithProviders(<ModerationPage />, { route, user: testUsers.editor });
}

function row(filmTitle: string) {
  const article = screen.getByRole('article', { name: filmTitle });
  return within(article);
}

describe('moderation queue', () => {
  it('lists every review with its film, author and status, asking for no status', async () => {
    const queries = serveQueue([first, second]);
    renderQueue();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Review moderation' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('2 reviews')).toBeInTheDocument();
    expect(document.title).toBe('Moderation · Movie Library');
    expect(row('Blade Runner').getByRole('link', { name: 'Blade Runner' })).toHaveAttribute(
      'href',
      '/movies/42',
    );
    expect(row('Blade Runner').getByText('Reviewer 1')).toBeInTheDocument();
    expect(row('Blade Runner').getByText('Visible')).toBeInTheDocument();
    expect(row('Alien').getByText('Hidden')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(queries).toEqual(['']);
  });

  it('keeps the status filter in the URL and sends it to the API', async () => {
    const queries = serveQueue([second]);
    const { userEvent, router } = renderQueue();
    await screen.findByText('1 review');

    await userEvent.click(screen.getByRole('link', { name: 'Hidden' }));

    expect(router.state.location.search).toBe('?status=hidden');
    expect(await screen.findByText('1 hidden review')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hidden' })).toHaveAttribute('aria-current', 'page');
    expect(queries).toEqual(['', 'status=hidden']);

    await userEvent.click(screen.getByRole('link', { name: 'All' }));
    expect(router.state.location.search).toBe('');
  });

  it('reads the filter from the URL, and ignores one it does not know', async () => {
    const queries = serveQueue([first]);
    const { unmount } = renderQueue('/moderation?status=visible');
    await screen.findByText('1 visible review');
    unmount();

    renderQueue('/moderation?status=deleted');
    await screen.findByText('1 review');
    expect(queries).toEqual(['status=visible', '']);
  });

  it('loads more reviews on request', async () => {
    const cursors: (string | null)[] = [];
    server.use(
      mockApi.get('/api/v1/moderation/reviews', ({ query }) => {
        cursors.push(query.get('cursor'));
        return query.get('cursor') === 'c2'
          ? makePage([second], { total: 2 })
          : makePage([first], { nextCursor: 'c2', total: 2 });
      }),
    );
    const { userEvent } = renderQueue();
    await screen.findByText('2 reviews');

    await userEvent.click(screen.getByRole('button', { name: 'Load more reviews' }));

    expect(await screen.findByRole('article', { name: 'Alien' })).toBeInTheDocument();
    expect(cursors).toEqual([null, 'c2']);
  });

  it('hides a review at once and confirms when the server agrees', async () => {
    serveQueue([first]);
    const gate = deferred();
    const changes: { path: string; body: unknown }[] = [];
    server.use(
      mockApi.patch('/api/v1/reviews/{id}/moderation', async ({ request, body }) => {
        changes.push({ path: new URL(request.url).pathname, body });
        await gate.promise;
        return { ...first, status: body.status };
      }),
    );
    const { userEvent } = renderQueue();
    await screen.findByText('1 review');

    await userEvent.click(screen.getByRole('button', { name: 'Hide the review by Reviewer 1' }));

    expect(row('Blade Runner').getByText('Hidden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show the review by Reviewer 1' })).toHaveFocus();
    gate.resolve();

    expect(await screen.findByText('The review by Reviewer 1 is hidden.')).toBeInTheDocument();
    expect(row('Blade Runner').getByText('Hidden')).toBeInTheDocument();
    expect(changes).toEqual([{ path: '/api/v1/reviews/1/moderation', body: { status: 'hidden' } }]);
  });

  it('shows the review as it was, with a message, when hiding fails', async () => {
    serveQueue([first]);
    server.use(mockApi.patch('/api/v1/reviews/{id}/moderation', () => problem(500)));
    const { userEvent } = renderQueue();
    await screen.findByText('1 review');

    await userEvent.click(screen.getByRole('button', { name: 'Hide the review by Reviewer 1' }));

    expect(await screen.findByText('The review was not changed.')).toBeInTheDocument();
    expect(row('Blade Runner').getByText('Visible')).toBeInTheDocument();
  });

  it('deletes a review after confirmation, taking it off the queue at once', async () => {
    serveQueue([first, second]);
    const gate = deferred();
    const deleted: string[] = [];
    server.use(
      mockApi.delete(
        '/api/v1/reviews/{id}',
        async ({ request }) => {
          deleted.push(new URL(request.url).pathname);
          await gate.promise;
        },
        { status: 204 },
      ),
    );
    const { userEvent } = renderQueue();
    await screen.findByText('2 reviews');

    await userEvent.click(screen.getByRole('button', { name: 'Delete the review by Reviewer 1' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete the review by Reviewer 1?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete review' }));

    await waitFor(() =>
      expect(screen.queryByRole('article', { name: 'Blade Runner' })).not.toBeInTheDocument(),
    );
    expect(screen.getByText('1 review')).toBeInTheDocument();
    gate.resolve();

    expect(await screen.findByText('The review by Reviewer 1 is deleted.')).toBeInTheDocument();
    expect(deleted).toEqual(['/api/v1/reviews/1']);
    expect(screen.queryByRole('article', { name: 'Blade Runner' })).not.toBeInTheDocument();
    // Focus moves to the start of the next review, not back to the top of the page.
    await waitFor(() => expect(screen.getByRole('link', { name: 'Alien' })).toHaveFocus());
  });

  it('brings a review back, with a message, when deleting it fails', async () => {
    serveQueue([first]);
    server.use(mockApi.delete('/api/v1/reviews/{id}', () => problem(500)));
    const { userEvent } = renderQueue();
    await screen.findByText('1 review');

    await userEvent.click(screen.getByRole('button', { name: 'Delete the review by Reviewer 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete review' }));

    expect(await screen.findByText('The review was not deleted.')).toBeInTheDocument();
    expect(await screen.findByRole('article', { name: 'Blade Runner' })).toBeInTheDocument();
  });

  it('shortens long reviews and expands them on request', async () => {
    const body = `${'A slow, haunting film about memory. '.repeat(12)}The end.`;
    serveQueue([makeModerationReview({ id: 3, body })]);
    const { userEvent } = renderQueue();
    await screen.findByText('1 review');

    const toggle = screen.getByRole('button', { name: 'Show the full review' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/The end\./)).not.toBeInTheDocument();

    await userEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveTextContent('Show less');
    expect(screen.getByText(/The end\./).textContent).toBe(body);
  });

  it('says when a filter has nothing, with a way back to all reviews', async () => {
    serveQueue([]);
    const { userEvent, router } = renderQueue('/moderation?status=hidden');

    expect(
      await screen.findByRole('heading', { level: 2, name: 'No hidden reviews' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Show all reviews' }));

    expect(router.state.location.search).toBe('');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'No reviews yet' }),
    ).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    serveQueue([first, second]);
    const { container } = renderQueue();
    await screen.findByText('2 reviews');

    await expectNoAxeViolations(container);
  });
});
