import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReviewStatus } from '../../src/common/domain.js';
import { encodeCursor } from '../../src/common/pagination/cursor.js';
import { auditLog, ratings, reviews, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import {
  createMovie,
  createRating,
  createReview,
  createUser,
  type CreatedMovie,
} from '../helpers/factories.js';

const listUrl = (movieId: number) => `/api/v1/movies/${movieId}/reviews`;
const reviewUrl = (reviewId: number) => `/api/v1/reviews/${reviewId}`;

type Caller = 'anonymous' | 'other member' | 'author' | 'editor' | 'admin';

interface ReviewBody {
  id: number;
  body: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
  author: { id: number; displayName: string };
  authorScore: number | null;
  isMine: boolean;
}

describe('reviews', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  function agentFor(caller: Caller, author: UserRow): Agent {
    switch (caller) {
      case 'anonymous':
        return anonymous(t);
      case 'author':
        return loginAs(t, author);
      case 'other member':
        return loginAs(t, 'member');
      default:
        return loginAs(t, caller);
    }
  }

  function storedReview(id: number) {
    return t.db.select().from(reviews).where(eq(reviews.id, id)).get();
  }

  function auditRowsFor(reviewId: number) {
    return t.db.select().from(auditLog).where(eq(auditLog.entityId, reviewId)).all();
  }

  function setCreatedAt(reviewId: number, createdAt: Date): void {
    t.db.update(reviews).set({ createdAt }).where(eq(reviews.id, reviewId)).run();
  }

  describe('GET /movies/:id/reviews', () => {
    const matrix: Array<[Caller, ReviewStatus, boolean]> = [
      ['anonymous', 'visible', true],
      ['anonymous', 'hidden', false],
      ['other member', 'visible', true],
      ['other member', 'hidden', false],
      ['author', 'visible', true],
      ['author', 'hidden', true],
      ['editor', 'visible', true],
      ['editor', 'hidden', true],
      ['admin', 'visible', true],
      ['admin', 'hidden', true],
    ];

    it.each(matrix)('%s, %s review: listed %s', async (caller, status, listed) => {
      const author = createUser(t.db);
      const movie = createMovie(t.db);
      const review = createReview(t.db, { movieId: movie.id, userId: author.id, status });
      const bystander = createReview(t.db, { movieId: movie.id, userId: createUser(t.db).id });
      setCreatedAt(bystander.id, new Date('2020-01-01T00:00:00.000Z'));

      const response = await agentFor(caller, author).get(listUrl(movie.id)).expect(200);

      const items = response.body.items as ReviewBody[];
      const expected = listed ? [review.id, bystander.id] : [bystander.id];
      expect(items.map((item) => item.id)).toEqual(expected);
      expect(response.body.total).toBe(expected.length);
      if (listed) {
        expect(items[0]).toMatchObject({ status, isMine: caller === 'author' });
      }
    });

    it('returns every field of a review', async () => {
      const author = createUser(t.db, { displayName: 'Ada Critic' });
      const movie = createMovie(t.db);
      createRating(t.db, { movieId: movie.id, userId: author.id, score: 9 });
      const review = createReview(t.db, {
        movieId: movie.id,
        userId: author.id,
        body: 'Still the best-looking film ever made.',
      });

      const response = await anonymous(t).get(listUrl(movie.id)).expect(200);

      expect(response.body).toEqual({
        items: [
          {
            id: review.id,
            body: 'Still the best-looking film ever made.',
            status: 'visible',
            createdAt: review.createdAt.toISOString(),
            updatedAt: review.updatedAt.toISOString(),
            author: { id: author.id, displayName: 'Ada Critic' },
            authorScore: 9,
            isMine: false,
          },
        ],
        nextCursor: null,
        total: 1,
      });
    });

    it('shows the author’s own rating of that movie as authorScore, or null', async () => {
      const rater = createUser(t.db);
      const nonRater = createUser(t.db);
      const movie = createMovie(t.db);
      const otherMovie = createMovie(t.db);
      createRating(t.db, { movieId: movie.id, userId: rater.id, score: 4 });
      // Neither another movie's rating nor another user's rating of this movie counts.
      createRating(t.db, { movieId: otherMovie.id, userId: nonRater.id, score: 10 });
      createRating(t.db, { movieId: movie.id, userId: createUser(t.db).id, score: 7 });
      createReview(t.db, { movieId: movie.id, userId: rater.id });
      createReview(t.db, { movieId: movie.id, userId: nonRater.id });

      const response = await anonymous(t).get(listUrl(movie.id)).expect(200);

      const scores = Object.fromEntries(
        (response.body.items as ReviewBody[]).map((item) => [item.author.id, item.authorScore]),
      );
      expect(scores).toEqual({ [rater.id]: 4, [nonRater.id]: null });

      await loginAs(t, nonRater).put(`/api/v1/movies/${movie.id}/rating`).send({ score: 6 });
      const after = await anonymous(t).get(listUrl(movie.id)).expect(200);
      const updated = (after.body.items as ReviewBody[]).find(
        (item) => item.author.id === nonRater.id,
      );
      expect(updated?.authorScore).toBe(6);
    });

    it('marks only the caller’s own review as isMine', async () => {
      const me = createUser(t.db);
      const movie = createMovie(t.db);
      const mine = createReview(t.db, { movieId: movie.id, userId: me.id });
      createReview(t.db, { movieId: movie.id, userId: createUser(t.db).id });

      const response = await loginAs(t, me).get(listUrl(movie.id)).expect(200);

      const flags = (response.body.items as ReviewBody[]).map((item) => [item.id, item.isMine]);
      expect(flags).toContainEqual([mine.id, true]);
      expect(flags.filter(([, isMine]) => isMine)).toHaveLength(1);
    });

    it('keeps the reviews of a disabled author, with the stored display name', async () => {
      const author = createUser(t.db, { displayName: 'Gone Quiet', disabled: true });
      const movie = createMovie(t.db);
      const review = createReview(t.db, { movieId: movie.id, userId: author.id });

      const response = await anonymous(t).get(listUrl(movie.id)).expect(200);

      expect(response.body.items).toEqual([
        expect.objectContaining({
          id: review.id,
          author: { id: author.id, displayName: 'Gone Quiet' },
        }),
      ]);
    });

    describe('pagination', () => {
      let movie: CreatedMovie;
      let visibleInOrder: number[];
      let allInOrder: number[];

      beforeAll(() => {
        movie = createMovie(t.db);
        const base = Date.parse('2026-06-01T00:00:00.000Z');
        // Several reviews share a creation time, so the id has to break the tie.
        const offsets = [0, 0, 0, 5, 5, 9, 12, 12, 20, 31, 31];
        const created = offsets.map((offset, index) => {
          const status: ReviewStatus = index % 4 === 1 ? 'hidden' : 'visible';
          const review = createReview(t.db, {
            movieId: movie.id,
            userId: createUser(t.db).id,
            status,
          });
          setCreatedAt(review.id, new Date(base + offset));
          return { id: review.id, offset, status };
        });
        const newestFirst = [...created].sort((a, b) => b.offset - a.offset || b.id - a.id);
        allInOrder = newestFirst.map((review) => review.id);
        visibleInOrder = newestFirst
          .filter((review) => review.status === 'visible')
          .map((review) => review.id);
      });

      async function walk(agent: Agent, limit: number) {
        const seen: number[] = [];
        const totals = new Set<number>();
        let cursor: string | null = null;
        let pages = 0;
        do {
          const query: Record<string, string | number> = cursor ? { limit, cursor } : { limit };
          const response = await agent.get(listUrl(movie.id)).query(query).expect(200);
          const items = response.body.items as ReviewBody[];
          expect(items.length).toBeLessThanOrEqual(limit);
          seen.push(...items.map((item) => item.id));
          totals.add(response.body.total as number);
          cursor = response.body.nextCursor as string | null;
          pages++;
        } while (cursor !== null && pages < 20);
        return { seen, totals: [...totals], pages };
      }

      it('walks every visible review newest first, without duplicates or gaps', async () => {
        const result = await walk(anonymous(t), 3);

        expect(result.seen).toEqual(visibleInOrder);
        expect(result.totals).toEqual([visibleInOrder.length]);
        expect(result.pages).toBe(Math.ceil(visibleInOrder.length / 3));
      });

      it('walks everything for an editor', async () => {
        const result = await walk(loginAs(t, 'editor'), 4);

        expect(result.seen).toEqual(allInOrder);
        expect(result.totals).toEqual([allInOrder.length]);
      });

      it('ends with a null cursor when the last page is exactly full', async () => {
        const response = await anonymous(t)
          .get(listUrl(movie.id))
          .query({ limit: visibleInOrder.length })
          .expect(200);

        expect(response.body.items).toHaveLength(visibleInOrder.length);
        expect(response.body.nextCursor).toBeNull();
      });

      it.each([
        ['garbage', 'not-a-cursor!'],
        ['a cursor for another sort', encodeCursor({ sort: 'title', value: 'Alien', id: 3 })],
        ['a cursor with a text value', encodeCursor({ sort: '-created', value: 'late', id: 3 })],
        ['a cursor with a fractional value', encodeCursor({ sort: '-created', value: 1.5, id: 3 })],
      ])('rejects %s with a 400 problem', async (_label, cursor) => {
        const response = await anonymous(t).get(listUrl(movie.id)).query({ cursor }).expect(400);

        expect(response.body).toMatchObject({ status: 400, errors: [{ path: 'cursor' }] });
      });

      it.each([0, 61, 'ten'])('rejects limit=%s', async (limit) => {
        const response = await anonymous(t).get(listUrl(movie.id)).query({ limit }).expect(400);

        expect(response.body.errors[0].path).toBe('limit');
      });
    });

    it('answers 404 for unknown and soft-deleted movies', async () => {
      const deleted = createMovie(t.db, { deletedAt: new Date() });
      createReview(t.db, { movieId: deleted.id, userId: createUser(t.db).id });

      await anonymous(t).get(listUrl(999_999)).expect(404);
      const response = await loginAs(t, 'admin').get(listUrl(deleted.id)).expect(404);
      expect(response.body).toMatchObject({ status: 404, detail: 'Movie not found.' });
    });
  });

  describe('POST /movies/:id/reviews', () => {
    it('creates a visible review and normalises its text', async () => {
      const member = createUser(t.db, { displayName: 'Nina' });
      const movie = createMovie(t.db);
      createRating(t.db, { movieId: movie.id, userId: member.id, score: 8 });

      const response = await loginAs(t, member)
        .post(listUrl(movie.id))
        .send({ body: '  Loved it.\r\n\r\n\r\n\r\nThe score\tis great.\u0007  ' })
        .expect(201);

      expect(response.body).toEqual({
        id: expect.any(Number),
        body: 'Loved it.\n\n\nThe score is great.',
        status: 'visible',
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        author: { id: member.id, displayName: 'Nina' },
        authorScore: 8,
        isMine: true,
      });
      expect(storedReview(response.body.id)?.body).toBe('Loved it.\n\n\nThe score is great.');
    });

    it('stores HTML and Markdown as plain text', async () => {
      const movie = createMovie(t.db);
      const body = '<script>alert(1)</script> **bold** [link](http://example.test)';

      const response = await loginAs(t, 'member')
        .post(listUrl(movie.id))
        .send({ body })
        .expect(201);

      expect(response.body.body).toBe(body);
    });

    it('answers a second review of the same movie with a 409 problem', async () => {
      const member = createUser(t.db);
      const movie = createMovie(t.db);
      const agent = loginAs(t, member);
      await agent.post(listUrl(movie.id)).send({ body: 'First take.' }).expect(201);

      const response = await agent
        .post(listUrl(movie.id))
        .send({ body: 'Second take.' })
        .expect(409);

      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({
        status: 409,
        title: 'Conflict',
        detail: 'You have already reviewed this movie. Edit your review instead.',
      });
      const stored = t.db.select().from(reviews).where(eq(reviews.movieId, movie.id)).all();
      expect(stored.map((review) => review.body)).toEqual(['First take.']);
    });

    it('lets one user review several movies and several users review one movie', async () => {
      const [first, second] = [createMovie(t.db), createMovie(t.db)];
      const member = loginAs(t, 'member');

      await member.post(listUrl(first.id)).send({ body: 'One.' }).expect(201);
      await member.post(listUrl(second.id)).send({ body: 'Two.' }).expect(201);
      await loginAs(t, 'member').post(listUrl(first.id)).send({ body: 'Three.' }).expect(201);
    });

    it.each([
      ['an empty body', ''],
      ['a body that is empty after trimming', ' \n\t\r\n '],
      ['a body of control characters', '\u0000\u0007\u001b'],
      ['4001 characters', 'x'.repeat(4001)],
      ['4001 characters after normalising', `  ${'y'.repeat(4001)}\n\n\n\n`],
      ['2001 emoji of two code points each', '❤️'.repeat(2001)],
      ['a number', 42],
      ['null', null],
    ])('rejects %s with a 400 problem on body', async (_label, body) => {
      const movie = createMovie(t.db);

      const response = await loginAs(t, 'member')
        .post(listUrl(movie.id))
        .send({ body })
        .expect(400);

      expect(response.body).toMatchObject({ status: 400 });
      expect(response.body.errors.map((error: { path: string }) => error.path)).toContain('body');
    });

    it.each([
      ['4000 characters', 'z'.repeat(4000)],
      ['4000 characters inside surrounding whitespace', ` \n ${'z'.repeat(4000)} \n `],
      ['2000 emoji of two code points each', '❤️'.repeat(2000)],
      ['one character', 'k'],
    ])('accepts %s', async (_label, body) => {
      const movie = createMovie(t.db);

      const response = await loginAs(t, 'member')
        .post(listUrl(movie.id))
        .send({ body })
        .expect(201);

      expect(response.body.body).toBe(body.trim());
    });

    it('rejects a missing body and unknown fields', async () => {
      const movie = createMovie(t.db);
      const member = loginAs(t, 'member');

      await member.post(listUrl(movie.id)).send({}).expect(400);
      const response = await member
        .post(listUrl(movie.id))
        .send({ body: 'Fine.', status: 'hidden' })
        .expect(400);
      expect(response.body.errors).toEqual([
        { path: 'status', message: 'property status should not exist' },
      ]);
    });

    it('requires a signed-in user', async () => {
      const movie = createMovie(t.db);

      await anonymous(t).post(listUrl(movie.id)).send({ body: 'Hi.' }).expect(401);
    });

    it('answers 404 for unknown and soft-deleted movies', async () => {
      const deleted = createMovie(t.db, { deletedAt: new Date() });
      const member = loginAs(t, 'member');

      await member.post(listUrl(999_999)).send({ body: 'Hi.' }).expect(404);
      await member.post(listUrl(deleted.id)).send({ body: 'Hi.' }).expect(404);
    });
  });

  describe('PATCH /reviews/:id', () => {
    function reviewByNewAuthor(status: ReviewStatus = 'visible') {
      const author = createUser(t.db);
      const review = createReview(t.db, {
        movieId: createMovie(t.db).id,
        userId: author.id,
        body: 'Original words.',
        status,
      });
      return { author, review };
    }

    it('lets the author rewrite the text', async () => {
      const { author, review } = reviewByNewAuthor();
      t.db
        .update(reviews)
        .set({ updatedAt: new Date('2020-01-01T00:00:00.000Z') })
        .where(eq(reviews.id, review.id))
        .run();

      const response = await loginAs(t, author)
        .patch(reviewUrl(review.id))
        .send({ body: '  Second thoughts.  ' })
        .expect(200);

      expect(response.body).toMatchObject({
        id: review.id,
        body: 'Second thoughts.',
        status: 'visible',
        isMine: true,
      });
      expect(Date.parse(response.body.updatedAt)).toBeGreaterThan(
        Date.parse('2020-01-01T00:00:00.000Z'),
      );
      expect(storedReview(review.id)?.body).toBe('Second thoughts.');
    });

    it.each([
      ['the identical text', 'First line.\nSecond line.'],
      ['text that only differs before normalisation', '  First line.\r\nSecond line.\t'],
    ])('does not mark the review edited when saved with %s', async (_label, body) => {
      const author = createUser(t.db);
      const review = createReview(t.db, {
        movieId: createMovie(t.db).id,
        userId: author.id,
        body: 'First line.\nSecond line.',
      });
      const writtenAt = new Date('2020-01-01T00:00:00.000Z');
      t.db
        .update(reviews)
        .set({ createdAt: writtenAt, updatedAt: writtenAt })
        .where(eq(reviews.id, review.id))
        .run();

      const response = await loginAs(t, author)
        .patch(reviewUrl(review.id))
        .send({ body })
        .expect(200);

      expect(response.body).toMatchObject({
        id: review.id,
        body: 'First line.\nSecond line.',
        createdAt: writtenAt.toISOString(),
        updatedAt: writtenAt.toISOString(),
        isMine: true,
      });
      expect(storedReview(review.id)?.updatedAt).toEqual(writtenAt);
    });

    it('keeps a hidden review hidden', async () => {
      const { author, review } = reviewByNewAuthor('hidden');

      const response = await loginAs(t, author)
        .patch(reviewUrl(review.id))
        .send({ body: 'Toned down.' })
        .expect(200);

      expect(response.body.status).toBe('hidden');
      expect(storedReview(review.id)?.status).toBe('hidden');
    });

    it.each(['member', 'editor', 'admin'] as const)(
      'forbids a %s who is not the author',
      async (role) => {
        const { review } = reviewByNewAuthor();

        const response = await loginAs(t, role)
          .patch(reviewUrl(review.id))
          .send({ body: 'Words put in your mouth.' })
          .expect(403);

        expect(response.body).toMatchObject({
          status: 403,
          detail: 'Only the author can edit a review.',
        });
        expect(storedReview(review.id)?.body).toBe('Original words.');
      },
    );

    it('answers 404 to another member for a hidden review, so it does not leak', async () => {
      const { review } = reviewByNewAuthor('hidden');

      const response = await loginAs(t, 'member')
        .patch(reviewUrl(review.id))
        .send({ body: 'Hello?' })
        .expect(404);

      expect(response.body).toMatchObject({ status: 404, detail: 'Review not found.' });
    });

    it('validates the body', async () => {
      const { author, review } = reviewByNewAuthor();

      await loginAs(t, author).patch(reviewUrl(review.id)).send({ body: '   ' }).expect(400);
      await loginAs(t, author)
        .patch(reviewUrl(review.id))
        .send({ body: 'x'.repeat(4001) })
        .expect(400);
      expect(storedReview(review.id)?.body).toBe('Original words.');
    });

    it('answers 401, 404 and 400 for anonymous callers, unknown ids and malformed ids', async () => {
      const { review } = reviewByNewAuthor();

      await anonymous(t).patch(reviewUrl(review.id)).send({ body: 'Hi.' }).expect(401);
      await loginAs(t, 'member').patch(reviewUrl(999_999)).send({ body: 'Hi.' }).expect(404);
      await loginAs(t, 'member').patch('/api/v1/reviews/0').send({ body: 'Hi.' }).expect(400);
    });
  });

  describe('DELETE /reviews/:id', () => {
    function reviewByNewAuthor(status: ReviewStatus = 'visible') {
      const author = createUser(t.db);
      const movie = createMovie(t.db);
      createRating(t.db, { movieId: movie.id, userId: author.id, score: 3 });
      const review = createReview(t.db, { movieId: movie.id, userId: author.id, status });
      return { author, movie, review };
    }

    it('lets the author delete their review, without an audit entry', async () => {
      const { author, movie, review } = reviewByNewAuthor();

      await loginAs(t, author).delete(reviewUrl(review.id)).expect(204);

      expect(storedReview(review.id)).toBeUndefined();
      expect(auditRowsFor(review.id)).toEqual([]);
      // The rating is separate from the review and stays.
      const rating = t.db.select().from(ratings).where(eq(ratings.movieId, movie.id)).get();
      expect(rating?.score).toBe(3);
    });

    it.each(['editor', 'admin'] as const)(
      'lets an %s delete someone else’s review and audits it without the text',
      async (role) => {
        const { author, movie, review } = reviewByNewAuthor('hidden');
        const moderator = createUser(t.db, { role });

        const response = await loginAs(t, moderator).delete(reviewUrl(review.id)).expect(204);

        expect(storedReview(review.id)).toBeUndefined();
        expect(auditRowsFor(review.id)).toEqual([
          {
            id: expect.any(Number),
            createdAt: expect.any(Date),
            actorId: moderator.id,
            action: 'review.delete',
            entityType: 'review',
            entityId: review.id,
            diff: {
              movieId: { from: movie.id, to: null },
              authorId: { from: author.id, to: null },
            },
            requestId: response.headers['x-request-id'],
          },
        ]);
      },
    );

    it('does not audit an editor deleting their own review', async () => {
      const editor = createUser(t.db, { role: 'editor' });
      const review = createReview(t.db, { movieId: createMovie(t.db).id, userId: editor.id });

      await loginAs(t, editor).delete(reviewUrl(review.id)).expect(204);

      expect(auditRowsFor(review.id)).toEqual([]);
    });

    it('forbids another member', async () => {
      const { review } = reviewByNewAuthor();

      const response = await loginAs(t, 'member').delete(reviewUrl(review.id)).expect(403);

      expect(response.body).toMatchObject({ status: 403 });
      expect(storedReview(review.id)).toBeDefined();
    });

    it('answers 404 to another member for a hidden review', async () => {
      const { review } = reviewByNewAuthor('hidden');

      await loginAs(t, 'member').delete(reviewUrl(review.id)).expect(404);

      expect(storedReview(review.id)).toBeDefined();
    });

    it('answers 401 for anonymous callers and 404 for unknown reviews', async () => {
      const { review } = reviewByNewAuthor();

      await anonymous(t).delete(reviewUrl(review.id)).expect(401);
      await loginAs(t, 'admin').delete(reviewUrl(999_999)).expect(404);
      expect(storedReview(review.id)).toBeDefined();
    });

    it('answers 404 for a review of a soft-deleted movie, even to its author', async () => {
      const author = createUser(t.db);
      const movie = createMovie(t.db, { deletedAt: new Date() });
      const review = createReview(t.db, { movieId: movie.id, userId: author.id });

      await loginAs(t, author).delete(reviewUrl(review.id)).expect(404);
      await loginAs(t, author).patch(reviewUrl(review.id)).send({ body: 'Hi.' }).expect(404);
      await loginAs(t, 'admin').delete(reviewUrl(review.id)).expect(404);
      expect(storedReview(review.id)).toBeDefined();
    });
  });
});
