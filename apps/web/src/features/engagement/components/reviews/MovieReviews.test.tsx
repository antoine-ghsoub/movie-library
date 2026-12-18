import { screen, waitFor, within } from '@testing-library/react';
import type { HttpHandler } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Review, User } from '@/api/types';
import { makePage, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { deferred, makeReview } from '../../testing';
import { MovieReviews } from './MovieReviews';

function renderReviews({
  reviews = [],
  user = testUsers.member,
  handlers = [],
}: { reviews?: Review[]; user?: User | null; handlers?: HttpHandler[] } = {}) {
  server.use(mockApi.get('/api/v1/movies/{id}/reviews', () => makePage(reviews)));
  server.use(...handlers);
  return renderWithProviders(<MovieReviews movieId={42} />, { route: '/movies/42', user });
}

/** The review written by `author`, as a landmark-like article named after them. */
function reviewBy(author: string) {
  return within(screen.getByRole('article', { name: author }));
}

function reviewField() {
  return screen.getByRole('textbox', { name: 'Write a review' });
}

const mine = makeReview({ id: 7, isMine: true, author: { id: 101, displayName: 'Mina Member' } });
const theirs = makeReview({ id: 5, authorScore: 8 });
const hiddenReview = makeReview({ id: 6, status: 'hidden' });

describe('reviews list', () => {
  it('shows each review with its author, score, date and Edited marker, newest first', async () => {
    renderReviews({
      reviews: [
        makeReview({ id: 2, authorScore: 9, updatedAt: '2026-03-04T08:00:00.000Z' }),
        makeReview({ id: 1 }),
      ],
    });

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Reviews (2)' }),
    ).toBeInTheDocument();
    const articles = screen.getAllByRole('article');
    expect(articles.map((article) => within(article).getByRole('heading').textContent)).toEqual([
      'Reviewer 2',
      'Reviewer 1',
    ]);
    expect(
      reviewBy('Reviewer 2').getByRole('img', { name: 'Rated 9 out of 10' }),
    ).toBeInTheDocument();
    expect(reviewBy('Reviewer 2').getByText(/Edited/)).toBeInTheDocument();
    expect(reviewBy('Reviewer 1').queryByText(/Edited/)).not.toBeInTheDocument();
    expect(reviewBy('Reviewer 1').getByText('Mar 1, 2026')).toBeInTheDocument();
    expect(reviewBy('Reviewer 1').queryByRole('img', { name: /^Rated/ })).not.toBeInTheDocument();
  });

  it('shows the body as plain text, keeping its line breaks', async () => {
    const body = '<script>window.hacked = true</script>\n\n<b>Not bold</b>, line two.';
    const { container } = renderReviews({ reviews: [makeReview({ id: 1, body })] });

    const text = await screen.findByText(/<script>/);
    expect(text.textContent).toBe(body);
    expect(text).toHaveClass('whitespace-pre-wrap');
    expect(container.querySelector('article script, article b')).toBeNull();
  });

  it('loads older reviews on request', async () => {
    const cursors: (string | null)[] = [];
    const { userEvent } = renderReviews({
      handlers: [
        mockApi.get('/api/v1/movies/{id}/reviews', ({ params, query }) => {
          cursors.push(`${params.id}:${query.get('cursor')}`);
          return query.get('cursor') === 'c2'
            ? makePage([makeReview({ id: 1 })], { total: 3 })
            : makePage([makeReview({ id: 3 }), makeReview({ id: 2 })], {
                nextCursor: 'c2',
                total: 3,
              });
        }),
      ],
    });
    await screen.findByRole('article', { name: 'Reviewer 3' });

    await userEvent.click(screen.getByRole('button', { name: 'Load more reviews' }));

    expect(await screen.findByRole('article', { name: 'Reviewer 1' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Load more reviews' })).not.toBeInTheDocument();
    expect(cursors).toEqual(['42:null', '42:c2']);
  });

  it('says so when there are none', async () => {
    renderReviews();
    expect(await screen.findByText('No reviews yet.')).toBeInTheDocument();
  });

  it('marks hidden reviews and tells their author why only they see it', async () => {
    renderReviews({ reviews: [{ ...hiddenReview, isMine: true }] });

    const review = await screen.findByRole('article', { name: 'Reviewer 6' });
    expect(within(review).getByText('Hidden')).toBeInTheDocument();
    expect(within(review).getByText(/A moderator hid this review/)).toBeInTheDocument();
  });
});

describe('what each role may do', () => {
  it('asks anonymous visitors to sign in, and offers them no controls', async () => {
    renderReviews({ reviews: [theirs], user: null });
    await screen.findByRole('article', { name: 'Reviewer 5' });

    expect(screen.getByRole('link', { name: 'Sign in to write a review' })).toHaveAttribute(
      'href',
      '/login?next=%2Fmovies%2F42',
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit|Delete|Hide/ })).not.toBeInTheDocument();
  });

  it('lets a member write a review but not touch other people’s', async () => {
    renderReviews({ reviews: [theirs] });
    await screen.findByRole('article', { name: 'Reviewer 5' });

    expect(reviewField()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit|Delete|Hide/ })).not.toBeInTheDocument();
  });

  it('gives the author Edit and Delete on their review, and no second form', async () => {
    renderReviews({ reviews: [mine, theirs] });
    await screen.findByRole('article', { name: 'Mina Member' });

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(reviewBy('Mina Member').getByText('You')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit your review' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete your review' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hide/ })).not.toBeInTheDocument();
    expect(reviewBy('Reviewer 5').queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['editor', testUsers.editor],
    ['admin', testUsers.admin],
  ])(
    'lets an %s hide, show and delete other people’s reviews, but not edit them',
    async (_, user) => {
      renderReviews({ reviews: [theirs, hiddenReview], user });
      await screen.findByRole('article', { name: 'Reviewer 5' });

      expect(
        reviewBy('Reviewer 5').getByRole('button', { name: 'Hide the review by Reviewer 5' }),
      ).toBeInTheDocument();
      expect(
        reviewBy('Reviewer 6').getByRole('button', { name: 'Show the review by Reviewer 6' }),
      ).toBeInTheDocument();
      expect(reviewBy('Reviewer 6').getByText('Hidden')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Delete the review by Reviewer 5' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    },
  );
});

describe('writing a review', () => {
  it('publishes it, adds it to the top of the list and moves focus to it', async () => {
    const posted: { path: string; body: unknown }[] = [];
    const published = makeReview({
      id: 9,
      isMine: true,
      author: { id: 101, displayName: 'Mina Member' },
      body: 'Rain, neon and a unicorn.',
    });
    const { userEvent } = renderReviews({
      reviews: [theirs],
      handlers: [
        mockApi.post(
          '/api/v1/movies/{id}/reviews',
          ({ request, body }) => {
            posted.push({ path: new URL(request.url).pathname, body });
            return published;
          },
          { status: 201 },
        ),
      ],
    });
    await screen.findByRole('article', { name: 'Reviewer 5' });

    await userEvent.type(reviewField(), 'Rain, neon and a unicorn.');
    await userEvent.click(screen.getByRole('button', { name: 'Publish review' }));

    const article = await screen.findByRole('article', { name: 'Mina Member' });
    expect(screen.getAllByRole('article')[0]).toBe(article);
    expect(posted).toEqual([
      { path: '/api/v1/movies/42/reviews', body: { body: 'Rain, neon and a unicorn.' } },
    ]);
    expect(screen.getByRole('heading', { level: 2, name: 'Reviews (2)' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await waitFor(() => expect(article).toHaveFocus());
    expect(await screen.findByText('Your review is published.')).toBeInTheDocument();
  });

  it('keeps the text and explains when the member has reviewed the film already', async () => {
    let listRequests = 0;
    const { userEvent } = renderReviews({
      handlers: [
        mockApi.get('/api/v1/movies/{id}/reviews', () => {
          listRequests += 1;
          // The earlier review only shows once the list reloads.
          return makePage(listRequests === 1 ? [theirs] : [mine, theirs]);
        }),
        mockApi.post(
          '/api/v1/movies/{id}/reviews',
          () =>
            problem(409, {
              detail: 'You have already reviewed this movie. Edit your review instead.',
            }),
          { status: 201 },
        ),
      ],
    });
    await screen.findByRole('article', { name: 'Reviewer 5' });

    await userEvent.type(reviewField(), 'Second thoughts.');
    await userEvent.click(screen.getByRole('button', { name: 'Publish review' }));

    expect(
      await screen.findByText('You have already reviewed this movie. Edit your review instead.'),
    ).toBeInTheDocument();
    expect(reviewField()).toHaveValue('Second thoughts.');
    expect(await screen.findByRole('article', { name: 'Mina Member' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit your review' })).toBeInTheDocument();
    expect(listRequests).toBe(2);
  });

  it('shows the server’s message under the field it is about', async () => {
    const { userEvent } = renderReviews({
      handlers: [
        mockApi.post(
          '/api/v1/movies/{id}/reviews',
          () =>
            problem(400, { errors: [{ path: 'body', message: 'body contains only whitespace' }] }),
          { status: 201 },
        ),
      ],
    });
    await screen.findByText('No reviews yet.');

    await userEvent.type(reviewField(), 'Fine.');
    await userEvent.click(screen.getByRole('button', { name: 'Publish review' }));

    expect(await screen.findByText('Body contains only whitespace')).toBeInTheDocument();
    expect(reviewField()).toHaveAttribute('aria-invalid', 'true');
    expect(reviewField()).toHaveFocus();
  });

  it('accepts 4,000 characters and refuses 4,001 before sending anything', async () => {
    const posted: unknown[] = [];
    const { userEvent } = renderReviews({
      handlers: [
        mockApi.post(
          '/api/v1/movies/{id}/reviews',
          ({ body }) => {
            posted.push(body);
            return problem(500);
          },
          { status: 201 },
        ),
      ],
    });
    await screen.findByText('No reviews yet.');

    await userEvent.click(reviewField());
    await userEvent.paste('a'.repeat(4001));
    expect(screen.getByText('4,001 / 4,000 characters (1 too many)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Publish review' }));
    expect(
      await screen.findByText('Keep your review to 4,000 characters or fewer.'),
    ).toBeInTheDocument();
    expect(posted).toEqual([]);

    await userEvent.keyboard('{Backspace}');
    expect(screen.getByText('4,000 / 4,000 characters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Publish review' }));
    await waitFor(() => expect(posted).toEqual([{ body: 'a'.repeat(4000) }]));
  });

  it('counts characters as the server does: an emoji is one, a heart with its variation selector two', async () => {
    const { userEvent } = renderReviews();
    await screen.findByText('No reviews yet.');

    await userEvent.click(reviewField());
    await userEvent.paste('😀');
    expect(screen.getByText('1 / 4,000 characters')).toBeInTheDocument();
    await userEvent.paste('❤️');
    expect(screen.getByText('3 / 4,000 characters')).toBeInTheDocument();
  });

  it('asks for some text first', async () => {
    const { userEvent } = renderReviews();
    await screen.findByText('No reviews yet.');

    await userEvent.type(reviewField(), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Publish review' }));

    expect(await screen.findByText('Write your review first.')).toBeInTheDocument();
  });
});

describe('editing and deleting', () => {
  it('lets the author edit their review, then returns focus to Edit', async () => {
    const patched: { path: string; body: unknown }[] = [];
    const { userEvent } = renderReviews({
      reviews: [mine],
      handlers: [
        mockApi.patch('/api/v1/reviews/{id}', ({ request, body }) => {
          patched.push({ path: new URL(request.url).pathname, body });
          return {
            ...mine,
            body: 'Better on a second viewing.',
            updatedAt: '2026-03-05T10:00:00.000Z',
          };
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit your review' }));

    const field = screen.getByRole('textbox', { name: 'Edit your review' });
    expect(field).toHaveFocus();
    expect(field).toHaveValue(mine.body);
    await userEvent.clear(field);
    await userEvent.type(field, 'Better on a second viewing.');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Better on a second viewing.')).toBeInTheDocument();
    expect(patched).toEqual([
      { path: '/api/v1/reviews/7', body: { body: 'Better on a second viewing.' } },
    ]);
    expect(reviewBy('Mina Member').getByText(/Edited/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Edit your review' })).toHaveFocus(),
    );
  });

  it('puts the review back unchanged when the edit is cancelled', async () => {
    const { userEvent } = renderReviews({ reviews: [mine] });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit your review' }));

    await userEvent.type(screen.getByRole('textbox', { name: 'Edit your review' }), ' Draft.');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByText(mine.body)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit your review' })).toHaveFocus();
  });

  it('deletes the author’s review after confirmation and offers the form again', async () => {
    const deleted: string[] = [];
    const { userEvent } = renderReviews({
      reviews: [mine, theirs],
      handlers: [
        mockApi.delete(
          '/api/v1/reviews/{id}',
          ({ request }) => {
            deleted.push(new URL(request.url).pathname);
          },
          { status: 204 },
        ),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete your review' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Delete your review?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete review' }));

    await waitFor(() =>
      expect(screen.queryByRole('article', { name: 'Mina Member' })).not.toBeInTheDocument(),
    );
    expect(deleted).toEqual(['/api/v1/reviews/7']);
    expect(reviewField()).toBeInTheDocument();
    expect(await screen.findByText('Your review is deleted.')).toBeInTheDocument();
  });

  it('keeps the review and the dialog when deleting fails', async () => {
    const { userEvent } = renderReviews({
      reviews: [mine],
      handlers: [mockApi.delete('/api/v1/reviews/{id}', () => problem(500))],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete your review' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete review' }));

    expect(await screen.findByText('The review was not deleted.')).toBeInTheDocument();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    // The open dialog hides the page from the accessibility tree, so look for the text.
    expect(screen.getByText(mine.body)).toBeInTheDocument();
  });

  it('lets an editor hide a review and show it again', async () => {
    const gate = deferred();
    const changes: { path: string; body: unknown }[] = [];
    const { userEvent } = renderReviews({
      reviews: [theirs],
      user: testUsers.editor,
      handlers: [
        mockApi.patch('/api/v1/reviews/{id}/moderation', async ({ request, body }) => {
          changes.push({ path: new URL(request.url).pathname, body });
          await gate.promise;
          return { ...theirs, status: body.status };
        }),
      ],
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Hide the review by Reviewer 5' }),
    );
    gate.resolve();

    expect(await reviewBy('Reviewer 5').findByText('Hidden')).toBeInTheDocument();
    expect(await screen.findByText('The review by Reviewer 5 is hidden.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show the review by Reviewer 5' }));

    await waitFor(() =>
      expect(reviewBy('Reviewer 5').queryByText('Hidden')).not.toBeInTheDocument(),
    );
    expect(changes).toEqual([
      { path: '/api/v1/reviews/5/moderation', body: { status: 'hidden' } },
      { path: '/api/v1/reviews/5/moderation', body: { status: 'visible' } },
    ]);
  });
});
