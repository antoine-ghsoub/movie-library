import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReviewStatus } from '../../src/common/domain.js';
import { auditLog, reviews } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createReview, createUser } from '../helpers/factories.js';

const moderationUrl = (reviewId: number) => `/api/v1/reviews/${reviewId}/moderation`;

describe('PATCH /reviews/:id/moderation', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const editedAt = new Date('2025-03-04T05:06:07.000Z');

  function newReview(status: ReviewStatus = 'visible') {
    const author = createUser(t.db);
    const movie = createMovie(t.db);
    const review = createReview(t.db, { movieId: movie.id, userId: author.id, status });
    t.db.update(reviews).set({ updatedAt: editedAt }).where(eq(reviews.id, review.id)).run();
    return { author, movie, review };
  }

  function auditRowsFor(reviewId: number) {
    return t.db.select().from(auditLog).where(eq(auditLog.entityId, reviewId)).all();
  }

  function storedReview(id: number) {
    return t.db.select().from(reviews).where(eq(reviews.id, id)).get();
  }

  it('hides a review and audits it', async () => {
    const { author, review } = newReview();
    const editor = createUser(t.db, { role: 'editor' });

    const response = await loginAs(t, editor)
      .patch(moderationUrl(review.id))
      .send({ status: 'hidden' })
      .expect(200);

    expect(response.body).toMatchObject({
      id: review.id,
      status: 'hidden',
      author: { id: author.id },
      isMine: false,
    });
    expect(storedReview(review.id)?.status).toBe('hidden');
    expect(auditRowsFor(review.id)).toEqual([
      {
        id: expect.any(Number),
        createdAt: expect.any(Date),
        actorId: editor.id,
        action: 'review.hide',
        entityType: 'review',
        entityId: review.id,
        diff: { status: { from: 'visible', to: 'hidden' } },
        requestId: response.headers['x-request-id'],
      },
    ]);
  });

  it('shows a hidden review again and audits it', async () => {
    const { review } = newReview('hidden');
    const admin = createUser(t.db, { role: 'admin' });

    const response = await loginAs(t, admin)
      .patch(moderationUrl(review.id))
      .send({ status: 'visible' })
      .expect(200);

    expect(response.body.status).toBe('visible');
    expect(auditRowsFor(review.id)).toEqual([
      expect.objectContaining({
        actorId: admin.id,
        action: 'review.show',
        diff: { status: { from: 'hidden', to: 'visible' } },
      }),
    ]);
  });

  it.each(['visible', 'hidden'] as const)(
    'treats setting a %s review to the same status as a no-op without an audit entry',
    async (status) => {
      const { review } = newReview(status);

      const response = await loginAs(t, 'editor')
        .patch(moderationUrl(review.id))
        .send({ status })
        .expect(200);

      expect(response.body.status).toBe(status);
      expect(auditRowsFor(review.id)).toEqual([]);
    },
  );

  it('does not mark the review as edited', async () => {
    const { review } = newReview();

    const response = await loginAs(t, 'editor')
      .patch(moderationUrl(review.id))
      .send({ status: 'hidden' })
      .expect(200);

    expect(response.body.updatedAt).toBe(editedAt.toISOString());
    expect(storedReview(review.id)?.updatedAt).toEqual(editedAt);
  });

  it('takes effect in the movie’s review list, where the author still sees it', async () => {
    const { author, movie, review } = newReview();
    await loginAs(t, 'editor').patch(moderationUrl(review.id)).send({ status: 'hidden' });

    const publicList = await anonymous(t).get(`/api/v1/movies/${movie.id}/reviews`).expect(200);
    const authorList = await loginAs(t, author)
      .get(`/api/v1/movies/${movie.id}/reviews`)
      .expect(200);

    expect(publicList.body).toMatchObject({ items: [], total: 0 });
    expect(authorList.body).toMatchObject({
      items: [{ id: review.id, status: 'hidden', isMine: true }],
      total: 1,
    });
  });

  it('keeps a full audit trail across hide, show and no-op requests', async () => {
    const { review } = newReview();
    const editor = loginAs(t, 'editor');

    for (const status of ['hidden', 'hidden', 'visible', 'hidden'] as const) {
      await editor.patch(moderationUrl(review.id)).send({ status }).expect(200);
    }

    expect(auditRowsFor(review.id).map((row) => row.action)).toEqual([
      'review.hide',
      'review.show',
      'review.hide',
    ]);
  });

  it('is for editors and admins only', async () => {
    const { author, review } = newReview();

    await anonymous(t).patch(moderationUrl(review.id)).send({ status: 'hidden' }).expect(401);
    await loginAs(t, 'member')
      .patch(moderationUrl(review.id))
      .send({ status: 'hidden' })
      .expect(403);
    // Not even the author may hide or show their own review.
    await loginAs(t, author).patch(moderationUrl(review.id)).send({ status: 'hidden' }).expect(403);
    expect(storedReview(review.id)?.status).toBe('visible');
    expect(auditRowsFor(review.id)).toEqual([]);
  });

  it.each([
    ['an unknown status', { status: 'deleted' }],
    ['a missing status', {}],
    ['an extra field', { status: 'hidden', body: 'New words.' }],
  ])('rejects %s with a 400 problem', async (_label, body) => {
    const { review } = newReview();

    const response = await loginAs(t, 'editor')
      .patch(moderationUrl(review.id))
      .send(body)
      .expect(400);

    expect(response.body).toMatchObject({ status: 400, errors: [expect.any(Object)] });
    expect(storedReview(review.id)?.status).toBe('visible');
  });

  it('answers 404 for unknown reviews and for reviews of soft-deleted movies', async () => {
    const deletedMovie = createMovie(t.db, { deletedAt: new Date() });
    const review = createReview(t.db, { movieId: deletedMovie.id, userId: createUser(t.db).id });
    const editor = loginAs(t, 'editor');

    await editor.patch(moderationUrl(999_999)).send({ status: 'hidden' }).expect(404);
    await editor.patch(moderationUrl(review.id)).send({ status: 'hidden' }).expect(404);
    expect(storedReview(review.id)?.status).toBe('visible');
  });
});
