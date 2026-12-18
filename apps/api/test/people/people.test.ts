import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { watchlistItems, type UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createUser, type CreatedMovie } from '../helpers/factories.js';

describe('people', () => {
  let t: TestApp;

  async function names(query: Record<string, string | number>): Promise<string[]> {
    const response = await anonymous(t).get('/api/v1/people').query(query).expect(200);
    return (response.body.items as Array<{ name: string }>).map((person) => person.name);
  }

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  describe('GET /people', () => {
    beforeAll(() => {
      createMovie(t.db, { directors: ['Vilmos Zsigmond'] });
      createMovie(t.db, { directors: ['Vilhelm Most'], cast: ['Denis Villeneuve'] });
      createMovie(t.db, { directors: ['Vilhelm Most'], cast: ['Kevil Grant'] });
      createMovie(t.db, { directors: ['Under_Score'], cast: ['Percent 100%'] });
      // Credits on deleted movies do not count towards "most credited".
      for (let index = 0; index < 3; index++) {
        createMovie(t.db, { directors: ['Ghost Credit'], deletedAt: new Date() });
      }
    });

    it('ranks name prefix, then word prefix, then substring; more movies first within a rank', async () => {
      expect(await names({ q: 'vil' })).toEqual([
        'Vilhelm Most', // starts with "vil", two movies
        'Vilmos Zsigmond', // starts with "vil", one movie
        'Denis Villeneuve', // a later word starts with "vil"
        'Kevil Grant', // "vil" inside a word
      ]);
    });

    it('ignores case and respects the limit', async () => {
      expect(await names({ q: 'VIL', limit: 2 })).toEqual(['Vilhelm Most', 'Vilmos Zsigmond']);
    });

    it('matches % and _ literally', async () => {
      expect(await names({ q: '_' })).toEqual(['Under_Score']);
      expect(await names({ q: '%' })).toEqual(['Percent 100%']);
      expect(await names({ q: 'zzz' })).toEqual([]);
    });

    it('lists the most credited people without q', async () => {
      const [first] = await names({ limit: 1 });

      expect(first).toBe('Vilhelm Most');
      expect(await names({ limit: 20 })).not.toContain('Ghost Credit');
    });

    it.each([
      [{ limit: 0 }, 'limit'],
      [{ limit: 21 }, 'limit'],
      [{ q: '' }, 'q'],
      [{ q: 'x'.repeat(101) }, 'q'],
    ])('rejects %o', async (query, path) => {
      const response = await anonymous(t).get('/api/v1/people').query(query).expect(400);

      expect(response.body.errors.map((error: { path: string }) => error.path)).toEqual([path]);
    });
  });

  describe('GET /people/:id', () => {
    let member: UserRow;
    let movies: Record<'early' | 'late' | 'acted' | 'deleted', CreatedMovie>;

    beforeAll(() => {
      member = createUser(t.db);
      movies = {
        early: createMovie(t.db, { title: 'Early', year: 1990, directors: ['Detail Person'] }),
        late: createMovie(t.db, {
          title: 'Late',
          year: 2020,
          directors: ['Detail Person'],
          cast: ['Detail Person', 'Someone Else'],
        }),
        acted: createMovie(t.db, { title: 'Acted', year: 2005, cast: ['Detail Person'] }),
        deleted: createMovie(t.db, {
          title: 'Deleted',
          year: 2021,
          directors: ['Detail Person'],
          deletedAt: new Date(),
        }),
      };
      t.db.insert(watchlistItems).values({ userId: member.id, movieId: movies.late.id }).run();
    });

    it('lists the movies a person directed and acted in, newest first, without deleted ones', async () => {
      const person = movies.early.directors[0]!;

      const response = await anonymous(t).get(`/api/v1/people/${person.id}`).expect(200);

      expect(response.body).toMatchObject({ id: person.id, name: 'Detail Person' });
      const titles = (list: Array<{ title: string }>) => list.map((movie) => movie.title);
      expect(titles(response.body.directed)).toEqual(['Late', 'Early']);
      expect(titles(response.body.actedIn)).toEqual(['Late', 'Acted']);
      expect(response.body.directed[0]).toMatchObject({
        id: movies.late.id,
        directors: [{ id: person.id, name: 'Detail Person' }],
        genres: [{ slug: 'drama' }],
        inWatchlist: null,
      });
    });

    it("marks the viewer's watchlist in the movie cards", async () => {
      const person = movies.early.directors[0]!;

      const response = await loginAs(t, member).get(`/api/v1/people/${person.id}`).expect(200);

      expect(response.body.directed).toMatchObject([
        { title: 'Late', inWatchlist: true },
        { title: 'Early', inWatchlist: false },
      ]);
    });

    it('is a 404 for an unknown person', async () => {
      const response = await anonymous(t).get('/api/v1/people/999999').expect(404);

      expect(response.body).toMatchObject({ status: 404, detail: 'Person not found' });
    });
  });
});
