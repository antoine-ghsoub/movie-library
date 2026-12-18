import { expectStatus, uniqueSuffix } from '../support/api';
import { expect, test } from '../support/fixtures';

interface MovieSummary {
  id: number;
  title: string;
  ratingAvg: number;
  ratingCount: number;
  inWatchlist: boolean | null;
}
interface MovieDetail extends MovieSummary {
  myRating: number | null;
  reviewCount: number;
}
interface Review {
  id: number;
  body: string;
  status: string;
  isMine: boolean;
  authorScore: number | null;
  author: { id: number; displayName: string };
}
interface Page<T> {
  items: T[];
  nextCursor: string | null;
  total: number;
}

test('member: register, rate, review, watchlist, sign out', async ({
  newMember,
  api: anonymous,
}) => {
  // Any film will do: the journey cleans up after itself.
  const list = await expectStatus<Page<MovieSummary>>(
    await anonymous.get('/movies', { sort: 'title', limit: 1 }),
    200,
  );
  const movieId = list.items[0]!.id;

  const api = await test.step('register: the new account is signed in as a member', async () => {
    const { api, user } = await newMember('journey');
    expect(user.role).toBe('member');
    expect(user.isDemo).toBe(false);
    expect(await api.me()).toMatchObject({ id: user.id, role: 'member' });
    return api;
  });

  await test.step('rate', async () => {
    const rating = await expectStatus<{ score: number; ratingCount: number }>(
      await api.put(`/movies/${movieId}/rating`, { score: 8 }),
      200,
    );
    expect(rating.score).toBe(8);
    const detail = await expectStatus<MovieDetail>(await api.get(`/movies/${movieId}`), 200);
    expect(detail.myRating).toBe(8);

    // Changing the score keeps one rating per user.
    const changed = await expectStatus<{ score: number; ratingCount: number }>(
      await api.put(`/movies/${movieId}/rating`, { score: 6 }),
      200,
    );
    expect(changed.score).toBe(6);
    expect(changed.ratingCount).toBe(rating.ratingCount);
  });

  let reviewId = 0;
  await test.step('review: write, read back, edit', async () => {
    const text = `E2E review ${uniqueSuffix()}: tense, well acted, a little long.`;
    const created = await expectStatus<Review>(
      await api.post(`/movies/${movieId}/reviews`, { body: text }),
      201,
    );
    reviewId = created.id;
    expect(created).toMatchObject({ body: text, isMine: true, authorScore: 6 });

    const reviews = await expectStatus<Page<Review>>(
      await anonymous.get(`/movies/${movieId}/reviews`, { limit: 60 }),
      200,
    );
    const seenByOthers = reviews.items.find((review) => review.id === reviewId);
    expect(seenByOthers).toMatchObject({ body: text, isMine: false });

    const edited = await expectStatus<Review>(
      await api.patch(`/reviews/${reviewId}`, { body: `${text} Edited.` }),
      200,
    );
    expect(edited.body).toBe(`${text} Edited.`);

    // A second review of the same film is refused.
    const duplicate = await api.post(`/movies/${movieId}/reviews`, { body: 'Again.' });
    expect(duplicate.status()).toBe(409);
  });

  await test.step('watchlist: add, list, remove', async () => {
    expect((await api.put(`/me/watchlist/${movieId}`)).status()).toBe(204);
    // Adding twice is harmless.
    expect((await api.put(`/me/watchlist/${movieId}`)).status()).toBe(204);

    const watchlist = await expectStatus<Page<MovieSummary>>(await api.get('/me/watchlist'), 200);
    expect(watchlist.total).toBe(1);
    expect(watchlist.items.map((movie) => movie.id)).toEqual([movieId]);
    const detail = await expectStatus<MovieDetail>(await api.get(`/movies/${movieId}`), 200);
    expect(detail.inWatchlist).toBe(true);

    expect((await api.delete(`/me/watchlist/${movieId}`)).status()).toBe(204);
    const empty = await expectStatus<Page<MovieSummary>>(await api.get('/me/watchlist'), 200);
    expect(empty.total).toBe(0);
  });

  await test.step('CSRF: an unsafe request without the header is refused', async () => {
    const response = await api.request.put(`/api/v1/me/watchlist/${movieId}`);
    expect(response.status()).toBe(403);
  });

  await test.step('clean up the review and the rating', async () => {
    expect((await api.delete(`/reviews/${reviewId}`)).status()).toBe(204);
    // Answers the film's new aggregate.
    expect((await api.delete(`/movies/${movieId}/rating`)).status()).toBe(200);
  });

  await test.step('sign out: the session is gone', async () => {
    expect((await api.post('/auth/logout')).status()).toBe(204);
    expect(await api.me()).toBeNull();
    const afterLogout = await api.put(`/movies/${movieId}/rating`, { score: 5 });
    expect(afterLogout.status()).toBe(401);
    expect(afterLogout.headers()['content-type']).toMatch(/^application\/problem\+json/);
  });
});

test('anonymous visitors cannot rate, review or keep a watchlist', async ({ api }) => {
  const list = await expectStatus<Page<MovieSummary>>(await api.get('/movies', { limit: 1 }), 200);
  const movieId = list.items[0]!.id;
  expect(list.items[0]!.inWatchlist).toBeNull();

  expect((await api.put(`/movies/${movieId}/rating`, { score: 7 })).status()).toBe(401);
  expect((await api.post(`/movies/${movieId}/reviews`, { body: 'Nice.' })).status()).toBe(401);
  expect((await api.get('/me/watchlist')).status()).toBe(401);
});
