// Creating, editing, deleting and restoring movies: validation, credits, partial updates, audit
// entries and who may do what.
import { and, asc, count, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, movies, people } from '../../src/db/schema.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createUser } from '../helpers/factories.js';

const validMovie = () => ({
  title: 'Arrival',
  year: 2016,
  overview: 'A linguist works with the military to talk to aliens.',
  genreSlugs: ['science-fiction', 'drama'],
  directors: [{ name: 'Denis Villeneuve' }],
  cast: [{ name: 'Amy Adams' }, { name: 'Jeremy Renner' }],
});

describe('movie CRUD', () => {
  let t: TestApp;
  let editor: Agent;
  let admin: Agent;

  const errorPaths = (body: { errors: Array<{ path: string }> }) =>
    [...new Set(body.errors.map((error) => error.path))].sort();

  function auditOf(movieId: number) {
    return t.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityType, 'movie'), eq(auditLog.entityId, movieId)))
      .orderBy(asc(auditLog.id))
      .all();
  }

  function peopleCount(): number {
    return t.db.select({ total: count() }).from(people).get()?.total ?? 0;
  }

  function storedMovie(id: number) {
    return t.db.select().from(movies).where(eq(movies.id, id)).get();
  }

  beforeAll(async () => {
    t = await createTestApp();
    editor = loginAs(t, 'editor');
    admin = loginAs(t, 'admin');
  });

  afterAll(async () => {
    await t.close();
  });

  describe('POST /movies', () => {
    it('creates a movie and answers with its detail', async () => {
      const response = await editor.post('/api/v1/movies').send(validMovie()).expect(201);

      expect(response.body).toMatchObject({
        id: expect.any(Number),
        title: 'Arrival',
        originalTitle: null,
        year: 2016,
        runtimeMinutes: null,
        genres: [
          { name: 'Drama', slug: 'drama' },
          { name: 'Science Fiction', slug: 'science-fiction' },
        ],
        directors: [{ id: expect.any(Number), name: 'Denis Villeneuve' }],
        cast: [
          { id: expect.any(Number), name: 'Amy Adams' },
          { id: expect.any(Number), name: 'Jeremy Renner' },
        ],
        ratingAvg: 0,
        ratingCount: 0,
        reviewCount: 0,
        myRating: null,
        inWatchlist: false,
        deletedAt: null,
      });
      expect(response.body.createdAt).toBe(response.body.updatedAt);
      const fetched = await anonymous(t).get(`/api/v1/movies/${response.body.id}`).expect(200);
      expect(fetched.body).toEqual({ ...response.body, inWatchlist: null });
    });

    it('reuses a person by name ignoring case, and creates the names it does not know', async () => {
      const existing = createMovie(t.db, { directors: ['Greta Gerwig'] }).directors[0]!;

      const first = await editor
        .post('/api/v1/movies')
        .send({
          ...validMovie(),
          directors: [{ name: 'greta GERWIG' }],
          cast: [{ name: 'Newcomer Nadia' }],
        })
        .expect(201);
      const second = await editor
        .post('/api/v1/movies')
        .send({ ...validMovie(), directors: [{ name: 'NEWCOMER nadia' }], cast: [] })
        .expect(201);

      expect(first.body.directors).toEqual([{ id: existing.id, name: 'Greta Gerwig' }]);
      expect(second.body.directors).toEqual(first.body.cast);
    });

    it('accepts people by id, and one person as both director and cast member', async () => {
      const { id } = createMovie(t.db, { directors: ['Clint Eastwood'] }).directors[0]!;

      const response = await editor
        .post('/api/v1/movies')
        .send({ ...validMovie(), directors: [{ id }], cast: [{ id }] })
        .expect(201);

      expect(response.body.directors).toEqual([{ id, name: 'Clint Eastwood' }]);
      expect(response.body.cast).toEqual([{ id, name: 'Clint Eastwood' }]);
    });

    it('keeps the cast in the order given', async () => {
      const cast = ['Third Billed', 'First Billed', 'Second Billed'].map((name) => ({ name }));

      const response = await editor
        .post('/api/v1/movies')
        .send({ ...validMovie(), cast })
        .expect(201);

      expect(response.body.cast.map((person: { name: string }) => person.name)).toEqual([
        'Third Billed',
        'First Billed',
        'Second Billed',
      ]);
    });

    it('rejects an unknown person id with the path of the entry, and creates nobody', async () => {
      const peopleBefore = peopleCount();

      const response = await editor
        .post('/api/v1/movies')
        .send({ ...validMovie(), cast: [{ name: 'Would Be Created' }, { id: 999999 }] })
        .expect(400);

      expect(response.body).toMatchObject({ status: 400, detail: 'The request is invalid.' });
      expect(response.body.errors).toEqual([
        { path: 'cast.1.id', message: 'no person has id 999999' },
      ]);
      expect(peopleCount()).toBe(peopleBefore);
    });

    it('rejects the same person twice in one list', async () => {
      const known = createMovie(t.db, { directors: ['Sofia Coppola'] }).directors[0]!;

      const byName = await editor
        .post('/api/v1/movies')
        .send({ ...validMovie(), cast: [{ name: 'Amy Adams' }, { name: 'AMY ADAMS' }] })
        .expect(400);
      const byIdAndName = await editor
        .post('/api/v1/movies')
        .send({ ...validMovie(), directors: [{ id: known.id }, { name: 'sofia coppola' }] })
        .expect(400);

      expect(byName.body.errors).toEqual([
        { path: 'cast.1.name', message: 'Amy Adams is already listed in cast' },
      ]);
      expect(byIdAndName.body.errors).toEqual([
        { path: 'directors.1.name', message: 'Sofia Coppola is already listed in directors' },
      ]);
    });

    it('validates the body, with a path for every field error', async () => {
      const response = await editor
        .post('/api/v1/movies')
        .send({
          ...validMovie(),
          title: '   ',
          genreSlugs: ['nope'],
          directors: [{ name: '' }],
          cast: [{ id: 1, name: 'Both' }],
          popularity: 5,
        })
        .expect(400);

      expect(errorPaths(response.body)).toEqual([
        'cast.0.id',
        'directors.0.name',
        'genreSlugs',
        'popularity',
        'title',
      ]);
    });

    it('records movie.create with every value in the diff', async () => {
      const editorUser = createUser(t.db, { role: 'editor' });

      const response = await loginAs(t, editorUser)
        .post('/api/v1/movies')
        .send({ ...validMovie(), runtimeMinutes: 116, cast: [] })
        .expect(201);

      const [entry, ...others] = auditOf(response.body.id);
      expect(others).toEqual([]);
      expect(entry).toMatchObject({
        actorId: editorUser.id,
        action: 'movie.create',
        requestId: expect.any(String),
      });
      expect(entry?.diff).toEqual({
        title: { from: null, to: 'Arrival' },
        year: { from: null, to: 2016 },
        runtimeMinutes: { from: null, to: 116 },
        overview: { from: null, to: validMovie().overview },
        genres: { from: [], to: ['drama', 'science-fiction'] },
        directors: { from: [], to: response.body.directors },
      });
    });
  });

  describe('PATCH /movies/:id', () => {
    const fullMovie = () =>
      createMovie(t.db, {
        title: 'Before',
        originalTitle: 'Avant',
        year: 1999,
        runtimeMinutes: 101,
        language: 'French',
        country: 'France',
        posterUrl: 'https://upload.wikimedia.org/before.jpg',
        posterLicense: 'free',
        posterWidth: 300,
        posterHeight: 450,
        genres: ['drama', 'comedy'],
        directors: ['Patch Director'],
        cast: ['Patch Actor One', 'Patch Actor Two'],
        updatedAt: new Date(Date.UTC(2020, 0, 1)),
      });

    it('changes only the fields sent', async () => {
      const movie = fullMovie();
      const before = await anonymous(t).get(`/api/v1/movies/${movie.id}`).expect(200);

      const response = await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({ title: 'After' })
        .expect(200);

      expect(response.body).toEqual({
        ...before.body,
        title: 'After',
        inWatchlist: false,
        updatedAt: expect.any(String),
      });
      expect(Date.parse(response.body.updatedAt)).toBeGreaterThan(
        Date.parse(before.body.updatedAt),
      );
    });

    it('clears optional fields with null', async () => {
      const movie = fullMovie();

      const response = await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({
          originalTitle: null,
          runtimeMinutes: null,
          posterUrl: null,
          language: null,
          country: null,
        })
        .expect(200);

      expect(response.body).toMatchObject({
        title: 'Before',
        originalTitle: null,
        runtimeMinutes: null,
        posterUrl: null,
        posterLicense: null,
        language: null,
        country: null,
      });
    });

    it('replaces a whole list and keeps the others', async () => {
      const movie = fullMovie();

      const response = await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({
          genreSlugs: ['war'],
          cast: [{ name: 'Patch Actor Two' }, { name: 'Patch Newcomer' }],
        })
        .expect(200);

      expect(response.body.genres).toEqual([{ name: 'War', slug: 'war' }]);
      expect(response.body.directors).toEqual([
        { id: movie.directors[0]!.id, name: 'Patch Director' },
      ]);
      expect(response.body.cast).toEqual([
        { id: movie.cast[1]!.id, name: 'Patch Actor Two' },
        { id: expect.any(Number), name: 'Patch Newcomer' },
      ]);
    });

    it('drops the poster licence and size when the poster URL changes', async () => {
      const movie = fullMovie();

      await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({ posterUrl: 'https://upload.wikimedia.org/wikipedia/en/new-poster.jpg' })
        .expect(200);

      expect(storedMovie(movie.id)).toMatchObject({
        posterUrl: 'https://upload.wikimedia.org/wikipedia/en/new-poster.jpg',
        posterLicense: null,
        posterWidth: null,
        posterHeight: null,
      });
    });

    it('records the changed fields only, with lists as readable arrays', async () => {
      const movie = fullMovie();
      const [actorOne, actorTwo] = movie.cast;

      await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({ title: 'Before', year: 2001, cast: [{ id: actorTwo!.id }], genreSlugs: ['war'] })
        .expect(200);

      const [entry] = auditOf(movie.id);
      expect(entry).toMatchObject({ action: 'movie.update' });
      expect(entry?.diff).toEqual({
        year: { from: 1999, to: 2001 },
        genres: { from: ['comedy', 'drama'], to: ['war'] },
        cast: {
          from: [
            { id: actorOne!.id, name: 'Patch Actor One' },
            { id: actorTwo!.id, name: 'Patch Actor Two' },
          ],
          to: [{ id: actorTwo!.id, name: 'Patch Actor Two' }],
        },
      });
    });

    it('writes nothing, not even updatedAt, when nothing changes', async () => {
      const movie = fullMovie();

      await editor.patch(`/api/v1/movies/${movie.id}`).send({}).expect(200);
      const response = await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({
          title: 'Before',
          runtimeMinutes: 101,
          genreSlugs: ['comedy', 'drama'],
          directors: [{ name: 'patch director' }],
          cast: [{ id: movie.cast[0]!.id }, { name: 'Patch Actor Two' }],
        })
        .expect(200);

      expect(auditOf(movie.id)).toEqual([]);
      expect(response.body.updatedAt).toBe('2020-01-01T00:00:00.000Z');
    });

    it('validates like a create', async () => {
      const movie = fullMovie();

      const nulls = await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({ title: null, genreSlugs: [] })
        .expect(400);
      const unknownPerson = await editor
        .patch(`/api/v1/movies/${movie.id}`)
        .send({ directors: [{ id: 999999 }] })
        .expect(400);

      expect(errorPaths(nulls.body)).toEqual(['genreSlugs', 'title']);
      expect(unknownPerson.body.errors).toEqual([
        { path: 'directors.0.id', message: 'no person has id 999999' },
      ]);
      expect(auditOf(movie.id)).toEqual([]);
    });

    it('is a 404 for an unknown or deleted movie', async () => {
      const deleted = createMovie(t.db, { deletedAt: new Date() });

      for (const id of [999999, deleted.id]) {
        const response = await editor
          .patch(`/api/v1/movies/${id}`)
          .send({ title: 'X' })
          .expect(404);
        expect(response.body).toMatchObject({ status: 404, detail: 'Movie not found' });
      }
    });
  });

  describe('DELETE /movies/:id and POST /movies/:id/restore', () => {
    it('soft-deletes: the movie is a 404 for everyone except admins', async () => {
      const movie = createMovie(t.db);

      await editor.delete(`/api/v1/movies/${movie.id}`).expect(204);

      for (const agent of [anonymous(t), loginAs(t, 'member'), editor]) {
        await agent.get(`/api/v1/movies/${movie.id}`).expect(404);
      }
      const asAdmin = await admin.get(`/api/v1/movies/${movie.id}`).expect(200);
      expect(asAdmin.body.deletedAt).toEqual(expect.any(String));
      expect(storedMovie(movie.id)?.deletedAt).toBeInstanceOf(Date);
      expect(auditOf(movie.id)).toMatchObject([
        { action: 'movie.delete', diff: { deletedAt: { from: null, to: asAdmin.body.deletedAt } } },
      ]);
    });

    it('is a 404 to delete a movie twice, or one that does not exist', async () => {
      const movie = createMovie(t.db);
      await editor.delete(`/api/v1/movies/${movie.id}`).expect(204);

      await editor.delete(`/api/v1/movies/${movie.id}`).expect(404);
      await editor.delete('/api/v1/movies/999999').expect(404);
      expect(auditOf(movie.id)).toHaveLength(1);
    });

    it('restores a deleted movie and audits it', async () => {
      const movie = createMovie(t.db);
      await editor.delete(`/api/v1/movies/${movie.id}`).expect(204);

      const response = await admin.post(`/api/v1/movies/${movie.id}/restore`).expect(200);

      expect(response.body).toMatchObject({ id: movie.id, deletedAt: null });
      await anonymous(t).get(`/api/v1/movies/${movie.id}`).expect(200);
      expect(auditOf(movie.id).map((entry) => entry.action)).toEqual([
        'movie.delete',
        'movie.restore',
      ]);
    });

    it('treats restoring a movie that is not deleted as a no-op', async () => {
      const movie = createMovie(t.db);

      const response = await admin.post(`/api/v1/movies/${movie.id}/restore`).expect(200);

      expect(response.body).toMatchObject({ id: movie.id, deletedAt: null });
      expect(auditOf(movie.id)).toEqual([]);
      await admin.post('/api/v1/movies/999999/restore').expect(404);
    });
  });

  describe('roles', () => {
    it('requires an editor to create, edit and delete', async () => {
      const movie = createMovie(t.db);
      const member = loginAs(t, 'member');

      await anonymous(t).post('/api/v1/movies').send(validMovie()).expect(401);
      await member.post('/api/v1/movies').send(validMovie()).expect(403);
      await member.patch(`/api/v1/movies/${movie.id}`).send({ title: 'X' }).expect(403);
      await member.delete(`/api/v1/movies/${movie.id}`).expect(403);
      expect(storedMovie(movie.id)).toMatchObject({ title: movie.title, deletedAt: null });
    });

    it('requires an admin to restore', async () => {
      const movie = createMovie(t.db, { deletedAt: new Date() });

      await editor.post(`/api/v1/movies/${movie.id}/restore`).expect(403);
      await admin.post(`/api/v1/movies/${movie.id}/restore`).expect(200);
    });
  });
});
