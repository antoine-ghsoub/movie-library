// Every filter of GET /movies, alone and combined. The catalog is created once and never changed,
// so each test can state the exact set of movies it expects.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createRating, createUser, type CreatedMovie } from '../helpers/factories.js';

type Query = Record<string, string | number | string[]>;

describe('GET /movies filters', () => {
  let t: TestApp;
  let movie: Record<
    'heat' | 'godfather' | 'amelie' | 'lostReel' | 'quiet' | 'paths' | 'deleted',
    CreatedMovie
  >;

  /** Titles of every movie matching the query, sorted, plus the reported total. */
  async function find(query: Query): Promise<{ titles: string[]; total: number }> {
    const response = await anonymous(t)
      .get('/api/v1/movies')
      .query({ limit: 60, ...query })
      .expect(200);
    const titles = (response.body.items as Array<{ title: string }>).map((item) => item.title);
    return { titles: titles.sort(), total: response.body.total as number };
  }

  async function titlesOf(query: Query): Promise<string[]> {
    const { titles, total } = await find(query);
    expect(total).toBe(titles.length);
    return titles;
  }

  beforeAll(async () => {
    t = await createTestApp();
    const [ann, bob] = [createUser(t.db), createUser(t.db)];
    const rate = (target: CreatedMovie, ...scores: number[]) =>
      scores.forEach((score, index) =>
        createRating(t.db, { movieId: target.id, userId: [ann, bob][index]!.id, score }),
      );

    movie = {
      heat: createMovie(t.db, {
        title: 'Heat',
        year: 1995,
        runtimeMinutes: 170,
        language: 'English',
        genres: ['action', 'crime', 'drama'],
        directors: ['Michael Mann'],
        cast: ['Al Pacino', 'Robert De Niro'],
      }),
      godfather: createMovie(t.db, {
        title: 'The Godfather',
        year: 1972,
        runtimeMinutes: 175,
        language: 'English',
        genres: ['crime', 'drama'],
        directors: ['Francis Ford Coppola'],
        cast: ['Marlon Brando', 'Al Pacino'],
      }),
      amelie: createMovie(t.db, {
        title: 'Amélie',
        year: 2001,
        runtimeMinutes: 122,
        language: 'French',
        genres: ['comedy', 'romance'],
        directors: ['Jean-Pierre Jeunet'],
      }),
      lostReel: createMovie(t.db, {
        title: 'Lost Reel',
        year: 1990,
        runtimeMinutes: null,
        language: null,
        genres: ['drama'],
      }),
      quiet: createMovie(t.db, {
        title: 'Quiet Film',
        year: 2010,
        runtimeMinutes: 90,
        language: 'english',
        genres: ['drama'],
      }),
      paths: createMovie(t.db, {
        title: 'Paths of Glory',
        year: 1957,
        runtimeMinutes: 88,
        language: 'English',
        genres: ['drama', 'war'],
        directors: ['Stanley Kubrick'],
      }),
      deleted: createMovie(t.db, {
        title: 'Deleted Crime Drama',
        year: 1995,
        runtimeMinutes: 170,
        language: 'English',
        genres: ['action', 'crime', 'drama'],
        cast: ['Al Pacino'],
        deletedAt: new Date(),
      }),
    };
    rate(movie.heat, 7, 9); // 8
    rate(movie.godfather, 10);
    rate(movie.amelie, 7);
    rate(movie.paths, 9);
    rate(movie.deleted, 10);
  });

  afterAll(async () => {
    await t.close();
  });

  it('lists every movie that is not deleted', async () => {
    expect(await titlesOf({})).toEqual([
      'Amélie',
      'Heat',
      'Lost Reel',
      'Paths of Glory',
      'Quiet Film',
      'The Godfather',
    ]);
  });

  describe('genre', () => {
    it('keeps the movies of one genre', async () => {
      expect(await titlesOf({ genre: 'crime' })).toEqual(['Heat', 'The Godfather']);
    });

    it('requires every genre when repeated (AND, not OR)', async () => {
      expect(await titlesOf({ genre: ['crime', 'action'] })).toEqual(['Heat']);
      expect(await titlesOf({ genre: ['war', 'drama'] })).toEqual(['Paths of Glory']);
      expect(await titlesOf({ genre: ['comedy', 'war'] })).toEqual([]);
    });

    it('ignores a repeated slug', async () => {
      expect(await titlesOf({ genre: ['crime', 'crime'] })).toEqual(['Heat', 'The Godfather']);
    });
  });

  describe('year range', () => {
    it('includes both bounds', async () => {
      expect(await titlesOf({ yearFrom: 1972, yearTo: 1995 })).toEqual([
        'Heat',
        'Lost Reel',
        'The Godfather',
      ]);
    });

    it('works with one bound', async () => {
      expect(await titlesOf({ yearFrom: 2001 })).toEqual(['Amélie', 'Quiet Film']);
      expect(await titlesOf({ yearTo: 1972 })).toEqual(['Paths of Glory', 'The Godfather']);
    });

    it('is empty when the bounds are inverted', async () => {
      expect(await titlesOf({ yearFrom: 2000, yearTo: 1990 })).toEqual([]);
    });
  });

  describe('runtime range', () => {
    it('includes both bounds', async () => {
      expect(await titlesOf({ runtimeMin: 122, runtimeMax: 170 })).toEqual(['Amélie', 'Heat']);
      expect(await titlesOf({ runtimeMax: 90 })).toEqual(['Paths of Glory', 'Quiet Film']);
    });

    it('excludes movies whose runtime is unknown', async () => {
      const titles = await titlesOf({ runtimeMin: 1 });

      expect(titles).not.toContain('Lost Reel');
      expect(titles).toHaveLength(5);
    });
  });

  describe('minRating', () => {
    it('keeps movies rated at least that much on average', async () => {
      expect(await titlesOf({ minRating: 8 })).toEqual(['Heat', 'Paths of Glory', 'The Godfather']);
      expect(await titlesOf({ minRating: 9.5 })).toEqual(['The Godfather']);
    });

    it('leaves out unrated movies at any value above 0', async () => {
      expect(await titlesOf({ minRating: 0.1 })).toEqual([
        'Amélie',
        'Heat',
        'Paths of Glory',
        'The Godfather',
      ]);
    });

    it('treats 0 as no constraint, so unrated movies stay', async () => {
      expect(await titlesOf({ minRating: 0 })).toEqual(await titlesOf({}));
    });
  });

  it('matches the language exactly, ignoring case', async () => {
    expect(await titlesOf({ language: 'ENGLISH' })).toEqual([
      'Heat',
      'Paths of Glory',
      'Quiet Film',
      'The Godfather',
    ]);
    expect(await titlesOf({ language: 'french' })).toEqual(['Amélie']);
    expect(await titlesOf({ language: 'Engl' })).toEqual([]);
  });

  it('keeps the movies a person directed or acted in', async () => {
    const pacino = movie.heat.cast.find((person) => person.name === 'Al Pacino')!;
    const mann = movie.heat.directors[0]!;

    expect(await titlesOf({ person: pacino.id })).toEqual(['Heat', 'The Godfather']);
    expect(await titlesOf({ person: mann.id })).toEqual(['Heat']);
    expect(await titlesOf({ person: 999999 })).toEqual([]);
  });

  it('combines filters with AND', async () => {
    expect(
      await titlesOf({
        genre: 'drama',
        yearFrom: 1970,
        runtimeMin: 150,
        language: 'english',
        minRating: 9,
      }),
    ).toEqual(['The Godfather']);
    expect(await titlesOf({ q: 'pacino', genre: 'action' })).toEqual(['Heat']);
    expect(await titlesOf({ q: 'pacino', sort: 'year', yearTo: 1980 })).toEqual(['The Godfather']);
  });

  it('counts the matches of the filters across pages', async () => {
    const response = await anonymous(t)
      .get('/api/v1/movies')
      .query({ genre: 'drama', limit: 2 })
      .expect(200);

    expect(response.body.items).toHaveLength(2);
    expect(response.body.total).toBe(5);
    expect(response.body.nextCursor).toEqual(expect.any(String));
  });

  it('rejects invalid filter values with the field paths', async () => {
    const response = await anonymous(t)
      .get('/api/v1/movies')
      .query({ genre: 'cooking', yearFrom: 1800, runtimeMin: 0, minRating: 11, person: 'x' })
      .expect(400);

    const paths = new Set(response.body.errors.map((error: { path: string }) => error.path));
    expect([...paths].sort()).toEqual(['genre', 'minRating', 'person', 'runtimeMin', 'yearFrom']);
  });
});
