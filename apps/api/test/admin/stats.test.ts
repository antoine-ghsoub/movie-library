import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/common/audit/audit.service.js';
import { GENRES } from '../../src/common/domain.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { watchlistItems } from '../../src/db/schema.js';
import { loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import {
  createMovie,
  createRating,
  createReview,
  createUser,
  type CreatedMovie,
} from '../helpers/factories.js';

describe('GET /admin/stats', () => {
  let t: TestApp;
  let admin: Agent;
  let alien: CreatedMovie;
  let vertigo: CreatedMovie;
  let tootsie: CreatedMovie;

  beforeAll(async () => {
    t = await createTestApp();
    admin = loginAs(t, createUser(t.db, { role: 'admin' }));
    createUser(t.db, { role: 'editor' });
    const ann = createUser(t.db);
    const bob = createUser(t.db);
    const raters = [ann, bob, createUser(t.db)];

    alien = createMovie(t.db, { title: 'Alien', year: 1955, genres: ['drama', 'crime'] });
    vertigo = createMovie(t.db, { title: 'Vertigo', year: 1958, genres: ['drama'] });
    tootsie = createMovie(t.db, { title: 'Tootsie', year: 1972, genres: ['comedy'] });
    // Soft-deleted: it and everything attached to it must not count.
    const deleted = createMovie(t.db, { year: 2001, genres: ['horror'], deletedAt: new Date() });

    for (const [movie, scores] of [
      [alien, [9, 8, 10]],
      [vertigo, [6, 7, 8]],
      [tootsie, [10]],
      [deleted, [10, 10, 10]],
    ] as const) {
      scores.forEach((score, i) => {
        createRating(t.db, { movieId: movie.id, userId: raters[i]!.id, score });
      });
    }
    createReview(t.db, { movieId: alien.id, userId: ann.id });
    createReview(t.db, { movieId: alien.id, userId: bob.id, status: 'hidden' });
    createReview(t.db, { movieId: deleted.id, userId: ann.id });
    t.db
      .insert(watchlistItems)
      .values([
        { userId: ann.id, movieId: alien.id },
        { userId: bob.id, movieId: alien.id },
        { userId: ann.id, movieId: tootsie.id },
        { userId: ann.id, movieId: deleted.id },
      ])
      .run();

    const audit = t.app.get(AuditService);
    t.app.get(DatabaseService).transaction((tx) => {
      for (let i = 1; i <= 12; i++) {
        audit.record(tx, { actor: null, action: 'test.entry', entityType: 'test', entityId: i });
      }
    });
  });

  afterAll(async () => {
    await t.close();
  });

  it('counts totals without soft-deleted movies or their activity', async () => {
    const { body } = await admin.get('/api/v1/admin/stats').expect(200);

    expect(body.totals).toEqual({
      movies: 3,
      deletedMovies: 1,
      people: 4,
      users: 5,
      ratings: 7,
      reviews: 2,
      hiddenReviews: 1,
      watchlistItems: 3,
    });
    expect(body.usersByRole).toEqual([
      { role: 'member', count: 3 },
      { role: 'editor', count: 1 },
      { role: 'admin', count: 1 },
    ]);
  });

  it('returns complete chart series: every genre, every decade in range, every score', async () => {
    const { body } = await admin.get('/api/v1/admin/stats').expect(200);

    expect(body.moviesPerGenre).toHaveLength(GENRES.length);
    expect(body.moviesPerGenre.map((genre: { name: string }) => genre.name)).toEqual(
      GENRES.map((genre) => genre.name).sort(),
    );
    expect(body.moviesPerGenre).toContainEqual({ name: 'Drama', slug: 'drama', count: 2 });
    expect(body.moviesPerGenre).toContainEqual({ name: 'Crime', slug: 'crime', count: 1 });
    expect(body.moviesPerGenre).toContainEqual({ name: 'Horror', slug: 'horror', count: 0 });

    expect(body.moviesPerDecade).toEqual([
      { decade: 1950, count: 2 },
      { decade: 1960, count: 0 },
      { decade: 1970, count: 1 },
    ]);
    expect(body.ratingsHistogram).toEqual(
      [0, 0, 0, 0, 0, 1, 1, 2, 1, 2].map((count, i) => ({ score: i + 1, count })),
    );
  });

  it('ranks top-rated (3 ratings or more) and most-watchlisted movies', async () => {
    const { body } = await admin.get('/api/v1/admin/stats').expect(200);

    expect(body.topRated).toEqual([
      { id: alien.id, title: 'Alien', year: 1955, ratingAvg: 9, ratingCount: 3 },
      { id: vertigo.id, title: 'Vertigo', year: 1958, ratingAvg: 7, ratingCount: 3 },
    ]);
    expect(body.mostWatchlisted).toEqual([
      { id: alien.id, title: 'Alien', year: 1955, count: 2 },
      { id: tootsie.id, title: 'Tootsie', year: 1972, count: 1 },
    ]);
  });

  it('includes the latest 10 audit entries, newest first', async () => {
    const { body } = await admin.get('/api/v1/admin/stats').expect(200);

    expect(body.recentActivity.map((entry: { entityId: number }) => entry.entityId)).toEqual([
      12, 11, 10, 9, 8, 7, 6, 5, 4, 3,
    ]);
    expect(body.recentActivity[0]).toMatchObject({ action: 'test.entry', actor: null });
  });
});
