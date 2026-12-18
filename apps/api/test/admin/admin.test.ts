import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { users, watchlistItems } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import {
  createMovie,
  createRating,
  createReview,
  createUser,
  TEST_PASSWORD,
} from '../helpers/factories.js';

const ADMIN_ROUTES = [
  ['get', '/api/v1/admin/stats'],
  ['get', '/api/v1/admin/runtime'],
  ['get', '/api/v1/admin/export'],
  ['post', '/api/v1/admin/reset-demo'],
] as const;

const nullableNumber = (value: unknown) => value === null || typeof value === 'number';

describe('admin endpoints', () => {
  let t: TestApp;
  let admin: Agent;

  beforeAll(async () => {
    t = await createTestApp();
    admin = loginAs(t, 'admin');
  });

  afterAll(async () => {
    await t.close();
  });

  it.each(ADMIN_ROUTES)('%s %s is for admins only', async (method, path) => {
    await anonymous(t)[method](path).expect(401);
    const member = await loginAs(t, 'member')[method](path).expect(403);
    expect(member.body).toMatchObject({ status: 403 });
    await loginAs(t, 'editor')[method](path).expect(403);
  });

  it('GET /admin/runtime reports process, container and database figures', async () => {
    const { body } = await admin.get('/api/v1/admin/runtime').expect(200);

    expect(body).toMatchObject({
      version: t.config.version,
      gitSha: t.config.gitSha,
      uptimeSeconds: expect.any(Number),
      nodeVersion: process.version,
      ai: {
        mode: 'fake',
        calls: 0,
        failures: 0,
        cacheHits: 0,
        queued: 0,
        fallbacks: 0,
        lastCallAt: null,
        lastDurationMs: null,
      },
    });
    expect(body.eventLoopDelay.p50Ms).toBeGreaterThanOrEqual(0);
    expect(body.eventLoopDelay.p99Ms).toBeGreaterThanOrEqual(body.eventLoopDelay.p50Ms);
    for (const value of Object.values(body.memory)) {
      expect(value).toBeGreaterThan(0);
    }
    // Real numbers inside a cgroup v2 container; null elsewhere (Windows, macOS, most CI hosts).
    expect(Object.keys(body.cgroup).sort()).toEqual(['currentBytes', 'limitBytes', 'peakBytes']);
    expect(Object.values(body.cgroup).every(nullableNumber)).toBe(true);
    expect(body.database.fileBytes).toBeGreaterThan(0);
    expect(body.database.walBytes).toBeGreaterThanOrEqual(0);
  });

  describe('GET /admin/export', () => {
    it('downloads every table as JSON, movies with their genre slugs', async () => {
      const reader = createUser(t.db, { email: 'reader@example.test', password: TEST_PASSWORD });
      const movie = createMovie(t.db, {
        title: 'Arrival',
        genres: ['science-fiction', 'drama'],
        directors: ['Denis Villeneuve'],
        cast: ['Amy Adams'],
      });
      createRating(t.db, { movieId: movie.id, userId: reader.id, score: 9 });
      createReview(t.db, { movieId: movie.id, userId: reader.id, body: 'Patient and moving.' });
      t.db.insert(watchlistItems).values({ userId: reader.id, movieId: movie.id }).run();

      const response = await admin.get('/api/v1/admin/export').expect(200);

      expect(response.headers['content-type']).toMatch(/^application\/json/);
      expect(response.headers['content-disposition']).toMatch(
        /^attachment; filename="movielib-export-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      const body = response.body;
      expect(body).toMatchObject({ exportedAt: expect.any(String), formatVersion: 1 });
      expect(body.movies).toContainEqual(
        expect.objectContaining({
          id: movie.id,
          title: 'Arrival',
          genres: ['drama', 'science-fiction'],
        }),
      );
      expect(body.people.map((person: { name: string }) => person.name)).toEqual(
        expect.arrayContaining(['Denis Villeneuve', 'Amy Adams']),
      );
      expect(body.credits).toContainEqual(
        expect.objectContaining({ movieId: movie.id, role: 'cast', position: 0 }),
      );
      expect(body.ratings).toContainEqual(
        expect.objectContaining({ movieId: movie.id, userId: reader.id, score: 9 }),
      );
      expect(body.reviews).toContainEqual(
        expect.objectContaining({ movieId: movie.id, body: 'Patient and moving.' }),
      );
      expect(body.watchlistItems).toContainEqual(
        expect.objectContaining({ movieId: movie.id, userId: reader.id }),
      );
    });

    it('contains no e-mail address or password hash anywhere', async () => {
      createUser(t.db, { email: 'private.person@example.test' });

      const response = await admin.get('/api/v1/admin/export').expect(200);

      for (const user of response.body.users) {
        expect(Object.keys(user).sort()).toEqual(['displayName', 'id', 'isDemo', 'role']);
      }
      const emails = t.db.select({ email: users.email }).from(users).all();
      expect(emails.length).toBeGreaterThan(1);
      for (const { email } of emails) {
        expect(response.text).not.toContain(email);
      }
      expect(response.text).not.toMatch(/\$argon2|passwordHash|password_hash|"email"|tokenHash/);
    });
  });
});
