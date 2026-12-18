import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor } from '../../src/common/pagination/cursor.js';
import { watchlistItems, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createUser } from '../helpers/factories.js';

interface Page {
  items: Array<{ id: number; title: string; inWatchlist: boolean | null }>;
  nextCursor: string | null;
  total: number;
}

describe('/me/watchlist', () => {
  let t: TestApp;

  /** A new member with an empty watchlist, and an agent signed in as them. */
  function newMember(): { user: UserRow; agent: Agent } {
    const user = createUser(t.db);
    return { user, agent: loginAs(t, user) };
  }

  async function walk(agent: Agent, limit: number): Promise<Page[]> {
    const pages: Page[] = [];
    let cursor: string | null = null;
    do {
      const page: Page = (
        await agent
          .get('/api/v1/me/watchlist')
          .query(cursor ? { limit, cursor } : { limit })
          .expect(200)
      ).body;
      pages.push(page);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return pages;
  }

  const rowsOf = (userId: number) =>
    t.db.select().from(watchlistItems).where(eq(watchlistItems.userId, userId)).all();

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  describe('PUT and DELETE', () => {
    it('adds a movie once, however many times it is sent', async () => {
      const { user, agent } = newMember();
      const movie = createMovie(t.db, { title: 'Twice Added' });

      await agent.put(`/api/v1/me/watchlist/${movie.id}`).expect(204);
      const [first] = rowsOf(user.id);
      await agent.put(`/api/v1/me/watchlist/${movie.id}`).expect(204);

      expect(rowsOf(user.id)).toEqual([first]); // same row, original date kept
      const response = await agent.get('/api/v1/me/watchlist').expect(200);
      expect(response.body).toMatchObject({
        items: [{ id: movie.id, title: 'Twice Added', inWatchlist: true }],
        total: 1,
        nextCursor: null,
      });
    });

    it('is a 404 to add a movie that does not exist or is deleted', async () => {
      const { user, agent } = newMember();
      const deleted = createMovie(t.db, { deletedAt: new Date() });

      await agent.put('/api/v1/me/watchlist/999999').expect(404);
      const response = await agent.put(`/api/v1/me/watchlist/${deleted.id}`).expect(404);

      expect(response.body).toMatchObject({ status: 404, detail: 'Movie not found' });
      expect(rowsOf(user.id)).toEqual([]);
    });

    it('removes a movie, and removing it again (or an unknown id) is still a 204', async () => {
      const { user, agent } = newMember();
      const movie = createMovie(t.db);
      await agent.put(`/api/v1/me/watchlist/${movie.id}`).expect(204);

      await agent.delete(`/api/v1/me/watchlist/${movie.id}`).expect(204);
      await agent.delete(`/api/v1/me/watchlist/${movie.id}`).expect(204);
      await agent.delete('/api/v1/me/watchlist/999999').expect(204);

      expect(rowsOf(user.id)).toEqual([]);
    });

    it('keeps every member’s list separate', async () => {
      const ann = newMember();
      const bob = newMember();
      const movie = createMovie(t.db);

      await ann.agent.put(`/api/v1/me/watchlist/${movie.id}`).expect(204);
      await bob.agent.delete(`/api/v1/me/watchlist/${movie.id}`).expect(204);

      expect(rowsOf(ann.user.id)).toHaveLength(1);
      const bobList = await bob.agent.get('/api/v1/me/watchlist').expect(200);
      expect(bobList.body).toMatchObject({ items: [], total: 0 });
    });

    it('requires a signed-in member', async () => {
      const movie = createMovie(t.db);

      await anonymous(t).get('/api/v1/me/watchlist').expect(401);
      await anonymous(t).put(`/api/v1/me/watchlist/${movie.id}`).expect(401);
      await anonymous(t).delete(`/api/v1/me/watchlist/${movie.id}`).expect(401);
    });
  });

  describe('GET', () => {
    it('pages most recently added first, ties broken by movie id, each movie once', async () => {
      const { user, agent } = newMember();
      const at = (minute: number) => new Date(Date.UTC(2026, 5, 1, 12, minute));
      const added = [at(1), at(2), at(2), at(2), at(3), at(4), at(4)].map((createdAt) => {
        const movie = createMovie(t.db);
        t.db.insert(watchlistItems).values({ userId: user.id, movieId: movie.id, createdAt }).run();
        return { movieId: movie.id, createdAt: createdAt.getTime() };
      });
      const expected = [...added]
        .sort((a, b) => b.createdAt - a.createdAt || b.movieId - a.movieId)
        .map((entry) => entry.movieId);

      const pages = await walk(agent, 2);

      expect(pages.flatMap((page) => page.items.map((item) => item.id))).toEqual(expected);
      expect(pages).toHaveLength(4);
      expect(pages.every((page) => page.total === added.length)).toBe(true);
      expect(pages.every((page) => page.items.every((item) => item.inWatchlist === true))).toBe(
        true,
      );
    });

    it('hides a deleted movie but keeps it, so a restore brings it back in place', async () => {
      const { user, agent } = newMember();
      const [, middle] = [1, 2, 3].map((minute) => {
        const movie = createMovie(t.db, { title: `Kept ${minute}` });
        const createdAt = new Date(Date.UTC(2026, 0, 1, 0, minute));
        t.db.insert(watchlistItems).values({ userId: user.id, movieId: movie.id, createdAt }).run();
        return movie;
      });
      const list = async () => (await agent.get('/api/v1/me/watchlist').expect(200)).body as Page;
      const titles = (page: Page) => page.items.map((item) => item.title);

      await loginAs(t, 'editor').delete(`/api/v1/movies/${middle!.id}`).expect(204);
      const whileDeleted = await list();
      expect(titles(whileDeleted)).toEqual(['Kept 3', 'Kept 1']);
      expect(whileDeleted.total).toBe(2);
      const kept = t.db
        .select()
        .from(watchlistItems)
        .where(and(eq(watchlistItems.userId, user.id), eq(watchlistItems.movieId, middle!.id)))
        .all();
      expect(kept).toHaveLength(1);

      await loginAs(t, 'admin').post(`/api/v1/movies/${middle!.id}/restore`).expect(200);
      expect(titles(await list())).toEqual(['Kept 3', 'Kept 2', 'Kept 1']);
    });

    it('rejects a cursor from another list, a malformed cursor and a bad limit', async () => {
      const { agent } = newMember();
      const catalogCursor = encodeCursor({ sort: 'popular', value: 1, id: 1 });

      const foreign = await agent.get('/api/v1/me/watchlist').query({ cursor: catalogCursor });
      const malformed = await agent.get('/api/v1/me/watchlist').query({ cursor: '!!!' });
      const tooLarge = await agent.get('/api/v1/me/watchlist').query({ limit: 61 });

      expect(foreign.status).toBe(400);
      expect(foreign.body.errors).toEqual([
        { path: 'cursor', message: 'cursor was issued for sort "popular", not "-added"' },
      ]);
      expect(malformed.status).toBe(400);
      expect(malformed.body.errors[0].path).toBe('cursor');
      expect(tooLarge.status).toBe(400);
      expect(tooLarge.body.errors[0].path).toBe('limit');
    });
  });
});
