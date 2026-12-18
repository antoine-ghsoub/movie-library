// Text limits are counted in code points, the unit of SQLite's length() in the CHECK constraints:
// "❤️" is two (U+2764 U+FE0F), where class-validator's @Length counts one. A value over a CHECK
// limit must be a 400 on its field, never a 500 from the database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

/** Two code points, counted as one character by @Length. */
const HEART = '❤️';

let sequence = 0;
const newAccount = (displayName: string) => {
  sequence += 1;
  return {
    email: `limits${sequence}@example.test`,
    displayName,
    password: 'a long enough password',
  };
};

const newMovie = (overrides: Record<string, unknown> = {}) => {
  sequence += 1;
  return {
    title: `Limits ${sequence}`,
    year: 2016,
    overview: 'An overview.',
    genreSlugs: ['drama'],
    directors: [{ name: `Director ${sequence}` }],
    cast: [],
    ...overrides,
  };
};

describe('text length limits in code points', () => {
  let t: TestApp;
  let editor: Agent;

  const errorPaths = (body: { errors: Array<{ path: string }> }) =>
    [...new Set(body.errors.map((error) => error.path))].sort();

  beforeAll(async () => {
    t = await createTestApp();
    editor = loginAs(t, 'editor');
  });

  afterAll(async () => {
    await t.close();
  });

  describe('POST /auth/register displayName (users_display_name_length: 1 to 50)', () => {
    it('rejects 30 emoji (60 code points) with a 400 on displayName', async () => {
      const response = await anonymous(t)
        .post('/api/v1/auth/register')
        .send(newAccount(HEART.repeat(30)))
        .expect(400);

      expect(errorPaths(response.body)).toEqual(['displayName']);
    });

    it('accepts exactly 50 code points', async () => {
      const response = await anonymous(t)
        .post('/api/v1/auth/register')
        .send(newAccount(HEART.repeat(25)))
        .expect(201);

      expect(response.body.user.displayName).toBe(HEART.repeat(25));
    });
  });

  describe('POST /movies', () => {
    it('rejects a title of 150 emoji (300 code points) with a 400 on title', async () => {
      const response = await editor
        .post('/api/v1/movies')
        .send(newMovie({ title: HEART.repeat(150) }))
        .expect(400);

      expect(errorPaths(response.body)).toEqual(['title']);
    });

    it('rejects a director name of 150 emoji with a 400 on directors.0.name', async () => {
      const response = await editor
        .post('/api/v1/movies')
        .send(newMovie({ directors: [{ name: HEART.repeat(150) }] }))
        .expect(400);

      expect(errorPaths(response.body)).toEqual(['directors.0.name']);
    });

    it('rejects an over-long title in PATCH too', async () => {
      const created = await editor.post('/api/v1/movies').send(newMovie()).expect(201);

      const response = await editor
        .patch(`/api/v1/movies/${created.body.id}`)
        .send({ title: HEART.repeat(101) })
        .expect(400);

      expect(errorPaths(response.body)).toEqual(['title']);
    });

    it('accepts a title and a cast name of exactly 200 code points', async () => {
      const response = await editor
        .post('/api/v1/movies')
        .send(newMovie({ title: HEART.repeat(100), cast: [{ name: HEART.repeat(100) }] }))
        .expect(201);

      expect(response.body.title).toBe(HEART.repeat(100));
      expect(response.body.cast).toEqual([{ id: expect.any(Number), name: HEART.repeat(100) }]);
    });
  });
});
