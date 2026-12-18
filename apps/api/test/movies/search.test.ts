// Full-text search through GET /movies?q=: matching rules, ranking, hostile input, and the FTS
// index staying in step with every change made through the API.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie } from '../helpers/factories.js';

describe('GET /movies?q=', () => {
  let t: TestApp;

  async function search(q: string, extra: Record<string, string> = {}): Promise<string[]> {
    const response = await anonymous(t)
      .get('/api/v1/movies')
      .query({ q, limit: 60, ...extra })
      .expect(200);
    return (response.body.items as Array<{ title: string }>).map((item) => item.title);
  }

  beforeAll(async () => {
    t = await createTestApp();
    createMovie(t.db, {
      title: 'The Godfather',
      overview: 'The aging patriarch of an organized crime dynasty transfers control.',
      directors: ['Francis Ford Coppola'],
      cast: ['Marlon Brando', 'Al Pacino'],
    });
    createMovie(t.db, {
      title: 'Amélie',
      originalTitle: 'Le Fabuleux Destin d’Amélie Poulain',
      overview: 'A shy waitress decides to change the lives of those around her.',
      directors: ['Jean-Pierre Jeunet'],
    });
    createMovie(t.db, {
      title: 'Arrival',
      overview: 'A linguist works with the military to communicate with visitors.',
      directors: ['Denis Villeneuve'],
      cast: ['Amy Adams'],
    });
    createMovie(t.db, { title: 'The Dark Knight', overview: 'Batman faces the Joker.' });
    createMovie(t.db, { title: 'The Dark Crystal', overview: 'A quest to heal a crystal.' });
    createMovie(t.db, {
      title: 'Zeppelin',
      overview: 'Aboard an airship, a crew discovers a stowaway.',
      popularity: 1,
    });
    createMovie(t.db, {
      title: 'Grounded',
      overview: 'A pilot dreams of the zeppelin his grandfather flew.',
      popularity: 99,
    });
  });

  afterAll(async () => {
    await t.close();
  });

  describe('matching', () => {
    it('matches the last word as a prefix while it is being typed', async () => {
      expect(await search('godf')).toEqual(['The Godfather']);
      expect(await search('the godf')).toEqual(['The Godfather']);
    });

    it('ignores case and accents in both directions', async () => {
      expect(await search('amelie')).toEqual(['Amélie']);
      expect(await search('AMÉLIE')).toEqual(['Amélie']);
      expect(await search('poulain')).toEqual(['Amélie']); // original title
    });

    it('finds a movie by a director or cast name (people_text)', async () => {
      expect(await search('villeneuve')).toEqual(['Arrival']);
      expect(await search('pacino')).toEqual(['The Godfather']);
      expect(await search('amy adams')).toEqual(['Arrival']);
    });

    it('requires every word of a multi-word query', async () => {
      expect(await search('dark knight')).toEqual(['The Dark Knight']);
      expect((await search('dark')).sort()).toEqual(['The Dark Crystal', 'The Dark Knight']);
      expect(await search('dark joker crystal')).toEqual([]);
    });

    it('treats text with nothing searchable in it as no text filter', async () => {
      const all = await search('', { sort: 'title' });

      expect(await search('***', { sort: 'title' })).toEqual(all);
      expect(all).toHaveLength(7);
    });
  });

  describe('ranking', () => {
    it('puts a title match above an overview-only match', async () => {
      // Grounded is far more popular, but "zeppelin" is only in its overview.
      expect(await search('zeppelin')).toEqual(['Zeppelin', 'Grounded']);
    });

    it('sorts by relevance by default with q, and by popularity without it', async () => {
      expect(await search('zeppelin', { sort: 'relevance' })).toEqual(['Zeppelin', 'Grounded']);
      expect(await search('zeppelin', { sort: 'popular' })).toEqual(['Grounded', 'Zeppelin']);
    });

    it('refuses sort=relevance without a search text', async () => {
      for (const query of [{ sort: 'relevance' }, { sort: 'relevance', q: '***' }]) {
        const response = await anonymous(t).get('/api/v1/movies').query(query).expect(400);

        expect(response.body).toMatchObject({ status: 400 });
        expect(response.body.errors).toEqual([
          { path: 'sort', message: 'sort "relevance" needs a search text in q' },
        ]);
      }
    });
  });

  describe('hostile input', () => {
    const inputs = [
      '"',
      '""',
      '*',
      'godf*',
      'NEAR(',
      'NEAR(godfather brando, 2)',
      ':',
      'title:godfather',
      '(',
      ')',
      '(godfather',
      'godfather OR arrival',
      'NOT godfather',
      '-godfather',
      '^godfather',
      '{title}: x',
      "'; DROP TABLE movies; --",
      '\u0000',
      '🎬🍿',
      'x'.repeat(200),
      'a b c d e f g h i j k l m n o p',
    ];

    it.each(inputs)('answers %j without a server error', async (q) => {
      const response = await anonymous(t).get('/api/v1/movies').query({ q });

      expect(response.status).toBe(200);
      expect(response.body.items).toEqual(expect.any(Array));
    });

    it('keeps operators literal: words, not FTS5 syntax', async () => {
      // As syntax these would find both movies (OR) and The Godfather (a title column filter).
      expect(await search('godfather OR arrival')).toEqual([]);
      expect(await search('title:godfather')).toEqual([]);
    });

    it('rejects a text longer than 200 characters as a 400', async () => {
      const response = await anonymous(t)
        .get('/api/v1/movies')
        .query({ q: 'x'.repeat(201) })
        .expect(400);

      expect(response.body.errors.map((error: { path: string }) => error.path)).toContain('q');
    });
  });

  describe('index in step with changes', () => {
    let editor: Agent;
    let admin: Agent;

    beforeAll(() => {
      editor = loginAs(t, 'editor');
      admin = loginAs(t, 'admin');
    });

    async function createViaApi(title: string): Promise<number> {
      const response = await editor
        .post('/api/v1/movies')
        .send({
          title,
          year: 2020,
          overview: 'An overview about a lighthouse keeper.',
          genreSlugs: ['drama'],
          directors: [{ name: 'Quentin Placeholder' }],
          cast: [{ name: 'Wilhelmina Castmember' }],
        })
        .expect(201);
      return response.body.id as number;
    }

    it('indexes a created movie, its overview and its people', async () => {
      await createViaApi('Lantern Night');

      expect(await search('lantern')).toEqual(['Lantern Night']);
      expect(await search('lighthouse keeper')).toEqual(['Lantern Night']);
      expect(await search('wilhelmina')).toEqual(['Lantern Night']);
    });

    it('re-indexes the title, the overview and the credits after an update', async () => {
      const id = await createViaApi('Old Harbour');

      await editor
        .patch(`/api/v1/movies/${id}`)
        .send({ title: 'New Harbour', overview: 'A ferry captain retires.' })
        .expect(200);
      expect(await search('old harbour')).toEqual([]);
      expect(await search('new harbour')).toEqual(['New Harbour']);
      expect(await search('ferry')).toEqual(['New Harbour']);

      await editor
        .patch(`/api/v1/movies/${id}`)
        .send({ directors: [{ name: 'Ottoline Newdirector' }], cast: [] })
        .expect(200);
      expect(await search('ottoline')).toEqual(['New Harbour']);
      expect(await search('new harbour placeholder')).toEqual([]);
      expect(await search('new harbour wilhelmina')).toEqual([]);
    });

    it('hides a deleted movie from search and finds it again once restored', async () => {
      const id = await createViaApi('Vanishing Point Blank');

      await editor.delete(`/api/v1/movies/${id}`).expect(204);
      expect(await search('vanishing')).toEqual([]);

      await admin.post(`/api/v1/movies/${id}/restore`).expect(200);
      expect(await search('vanishing')).toEqual(['Vanishing Point Blank']);
    });
  });
});
