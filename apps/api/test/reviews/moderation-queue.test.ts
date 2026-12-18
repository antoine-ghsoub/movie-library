import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReviewStatus } from '../../src/common/domain.js';
import { reviews, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createReview, createUser } from '../helpers/factories.js';

const QUEUE = '/api/v1/moderation/reviews';

interface QueueItem {
  id: number;
  status: ReviewStatus;
  movie: { id: number; title: string };
  isMine: boolean;
}

// The queue lists every review in the database, so this file has an app of its own: the totals
// below are exact.
describe('GET /moderation/reviews', () => {
  let t: TestApp;
  let editorUser: UserRow;
  let editor: Agent;
  /** The reviews of active movies, newest first. */
  let expected: Array<{ id: number; status: ReviewStatus; movie: { id: number; title: string } }>;
  let deletedMovieReviewIds: number[];
  let editorsOwnReviewId: number;
  let bravo: { id: number; title: string };

  beforeAll(async () => {
    t = await createTestApp();
    editorUser = createUser(t.db, { role: 'editor' });
    editor = loginAs(t, editorUser);

    const alpha = createMovie(t.db, { title: 'Alpha' });
    bravo = createMovie(t.db, { title: 'Bravo' });
    const deleted = createMovie(t.db, { title: 'Gone', deletedAt: new Date() });
    const titles = new Map([alpha, bravo, deleted].map((movie) => [movie.id, movie.title]));
    createRating(t.db, { movieId: bravo.id, userId: editorUser.id, score: 5 });
    const base = Date.parse('2026-01-01T00:00:00.000Z');

    const seed: Array<[number, ReviewStatus, number, UserRow?]> = [
      [alpha.id, 'visible', 0],
      [alpha.id, 'hidden', 10],
      [alpha.id, 'visible', 10], // same time as the previous one: the id breaks the tie
      [alpha.id, 'hidden', 40],
      [bravo.id, 'visible', 20, editorUser],
      [bravo.id, 'hidden', 30],
      [bravo.id, 'visible', 50],
      [deleted.id, 'visible', 60],
      [deleted.id, 'hidden', 15],
    ];
    const created = seed.map(([movieId, status, offset, author]) => {
      const review = createReview(t.db, {
        movieId,
        userId: (author ?? createUser(t.db)).id,
        status,
      });
      t.db
        .update(reviews)
        .set({ createdAt: new Date(base + offset) })
        .where(eq(reviews.id, review.id))
        .run();
      return { id: review.id, status, movieId, offset, author };
    });

    expected = created
      .filter((review) => review.movieId !== deleted.id)
      .sort((a, b) => b.offset - a.offset || b.id - a.id)
      .map(({ id, status, movieId }) => ({
        id,
        status,
        movie: { id: movieId, title: titles.get(movieId) ?? '' },
      }));
    deletedMovieReviewIds = created
      .filter((review) => review.movieId === deleted.id)
      .map((review) => review.id);
    editorsOwnReviewId = created.find((review) => review.author === editorUser)?.id ?? 0;
  });

  afterAll(async () => {
    await t.close();
  });

  async function walk(query: Record<string, string | number>) {
    const seen: number[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const response = await editor
        .get(QUEUE)
        .query(cursor ? { ...query, cursor } : query)
        .expect(200);
      seen.push(...(response.body.items as QueueItem[]).map((item) => item.id));
      cursor = response.body.nextCursor as string | null;
      pages++;
    } while (cursor !== null && pages < 20);
    return { seen, pages };
  }

  it('lists the reviews of active movies newest first, each with its movie', async () => {
    const response = await editor.get(QUEUE).expect(200);

    const items = response.body.items as QueueItem[];
    expect(items.map(({ id, movie }) => ({ id, movie }))).toEqual(
      expected.map(({ id, movie }) => ({ id, movie })),
    );
    expect(response.body).toMatchObject({ total: expected.length, nextCursor: null });
  });

  it('leaves out reviews of soft-deleted movies', async () => {
    const response = await editor.get(QUEUE).query({ status: 'hidden' }).expect(200);

    const ids = (response.body.items as QueueItem[]).map((item) => item.id);
    for (const id of deletedMovieReviewIds) {
      expect(ids).not.toContain(id);
    }
  });

  it('returns the full review shape, with isMine relative to the moderator', async () => {
    const response = await editor.get(QUEUE).expect(200);

    const mine = (response.body.items as QueueItem[]).filter((item) => item.isMine);
    expect(mine).toEqual([
      {
        id: editorsOwnReviewId,
        body: expect.any(String),
        status: 'visible',
        createdAt: '2026-01-01T00:00:00.020Z',
        updatedAt: expect.any(String),
        author: { id: editorUser.id, displayName: editorUser.displayName },
        authorScore: 5,
        isMine: true,
        movie: { id: bravo.id, title: 'Bravo' },
      },
    ]);
  });

  it.each(['visible', 'hidden'] as const)('filters by status=%s', async (status) => {
    const response = await editor.get(QUEUE).query({ status }).expect(200);

    const wanted = expected.filter((review) => review.status === status).map(({ id }) => id);
    expect((response.body.items as QueueItem[]).map((item) => item.id)).toEqual(wanted);
    expect(response.body.total).toBe(wanted.length);
  });

  it('pages through the whole queue without duplicates or gaps', async () => {
    const result = await walk({ limit: 2 });

    expect(result.seen).toEqual(expected.map((review) => review.id));
    expect(result.pages).toBe(Math.ceil(expected.length / 2));
  });

  it('pages through a filtered queue', async () => {
    const result = await walk({ limit: 1, status: 'hidden' });

    expect(result.seen).toEqual(
      expected.filter((review) => review.status === 'hidden').map((review) => review.id),
    );
  });

  it('is for editors and admins only', async () => {
    await anonymous(t).get(QUEUE).expect(401);
    await loginAs(t, 'member').get(QUEUE).expect(403);
    await loginAs(t, 'admin').get(QUEUE).expect(200);
  });

  it.each([
    ['an unknown status', { status: 'deleted' }, 'status'],
    ['an unknown parameter', { movieId: 1 }, 'movieId'],
    ['a malformed cursor', { cursor: '***' }, 'cursor'],
    ['a limit above 60', { limit: 61 }, 'limit'],
  ])('rejects %s with a 400 problem', async (_label, query, path) => {
    const response = await editor.get(QUEUE).query(query).expect(400);

    expect(response.body).toMatchObject({ status: 400, errors: [{ path }] });
  });
});
