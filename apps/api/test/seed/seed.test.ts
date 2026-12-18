import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, count, eq, sql } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordService } from '../../src/common/auth/password.service.js';
import { SEED_VERSION_KEY } from '../../src/common/domain.js';
import { toFtsQuery } from '../../src/common/search/fts-query.js';
import type { AppDatabase } from '../../src/db/connection.js';
import { DatabaseService } from '../../src/db/database.service.js';
import {
  appMeta,
  movieCredits,
  movieGenres,
  movies,
  people,
  ratings,
  reviews,
  users,
} from '../../src/db/schema.js';
import {
  CRITIC_ACCOUNTS,
  CRITIC_COUNT,
  DEMO_EDITOR_PASSWORD,
  DEMO_MEMBER_PASSWORD,
} from '../../src/seed/demo-accounts.js';
import type { SeedSnapshot, SnapshotMovie } from '../../src/seed/seed-snapshot.js';
import { SeedService } from '../../src/seed/seed.service.js';
import { TEST_PASSWORD } from '../helpers/factories.js';
import { startSeedApp, type SeedApp } from './seed-app.js';

function rowCounts(db: AppDatabase) {
  const countOf = (table: SQLiteTable) =>
    db.select({ value: count() }).from(table).get()?.value ?? 0;
  return {
    movies: countOf(movies),
    people: countOf(people),
    credits: countOf(movieCredits),
    movieGenres: countOf(movieGenres),
    ratings: countOf(ratings),
    reviews: countOf(reviews),
    users: countOf(users),
  };
}

function seedVersion(db: AppDatabase): string | undefined {
  return db.select().from(appMeta).where(eq(appMeta.key, SEED_VERSION_KEY)).get()?.value;
}

/** Movies whose stored aggregates differ from a fresh aggregate of their ratings. */
function staleAggregates(db: AppDatabase) {
  return db.all<{ id: number }>(sql`
    select m.id from movies m
    where m.rating_count != (select count(*) from ratings r where r.movie_id = m.id)
       or m.rating_avg != coalesce((select avg(r.score) from ratings r where r.movie_id = m.id), 0)
  `);
}

function searchTitles(app: SeedApp, text: string): string[] {
  const rows = app.app
    .get(DatabaseService)
    .sqlite.prepare(
      `select m.title from movies_fts join movies m on m.id = movies_fts.rowid
       where movies_fts match ? and m.deleted_at is null order by bm25(movies_fts)`,
    )
    .all(toFtsQuery(text)) as { title: string }[];
  return rows.map((row) => row.title);
}

describe('seeding the bundled snapshot', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'movielib-seed-'));
  let app: SeedApp;

  beforeAll(async () => {
    app = await startSeedApp({ dataDir });
  });

  afterAll(async () => {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('loads at least 400 movies, each with a director, genres and a popularity', () => {
    const counts = rowCounts(app.db);
    expect(counts.movies).toBeGreaterThanOrEqual(400);

    const incomplete = app.db.all<{ id: number }>(sql`
      select m.id from movies m
      where not exists (select 1 from movie_credits c where c.movie_id = m.id and c.role = 'director')
         or not exists (select 1 from movie_genres g where g.movie_id = m.id)
         or m.popularity < 30 or m.wikidata_id is null or m.people_text = ''
    `);
    expect(incomplete).toEqual([]);
    expect(seedVersion(app.db)).toMatch(/^\d{4}-\d{2}-\d{2}:\d+:[0-9a-f]{12}$/);
    expect(app.app.get(SeedService).isSeeded()).toBe(true);
    expect(app.logs.some((entry) => entry.message.startsWith('Seeded snapshot'))).toBe(true);
  });

  it('maps a snapshot record onto the movie columns, credits in billing order', () => {
    const movie = app.db.select().from(movies).where(eq(movies.wikidataId, 'Q595')).get();
    expect(movie).toMatchObject({
      title: 'The Intouchables',
      year: 2011,
      runtimeMinutes: 112,
      language: 'French',
      country: 'France',
      imdbId: 'tt1675434',
      popularity: 62,
      posterUrl: 'https://upload.wikimedia.org/wikipedia/en/9/93/The_Intouchables.jpg',
      posterWidth: 220,
      posterHeight: 299,
      posterLicense: 'non-free',
      wikipediaUrl: 'https://en.wikipedia.org/wiki/The_Intouchables',
      deletedAt: null,
    });
    expect(movie?.peopleText.startsWith('Olivier Nakache Éric Toledano François Cluzet')).toBe(
      true,
    );

    const credits = app.db
      .select({ role: movieCredits.role, position: movieCredits.position, name: people.name })
      .from(movieCredits)
      .innerJoin(people, eq(people.id, movieCredits.personId))
      .where(eq(movieCredits.movieId, movie!.id))
      .orderBy(asc(movieCredits.role), asc(movieCredits.position))
      .all();
    expect(credits.slice(0, 3)).toEqual([
      { role: 'cast', position: 0, name: 'François Cluzet' },
      { role: 'cast', position: 1, name: 'Omar Sy' },
      { role: 'cast', position: 2, name: 'Alba Gaïa Bellugi' },
    ]);
    expect(credits.filter((credit) => credit.role === 'director').map((c) => c.name)).toEqual([
      'Olivier Nakache',
      'Éric Toledano',
    ]);
  });

  it('makes seeded movies searchable by title and by person', () => {
    expect(searchTitles(app, 'intouchables')).toContain('The Intouchables');
    expect(searchTitles(app, 'omar sy')).toContain('The Intouchables');
  });

  it('gives every movie synthetic ratings whose aggregate is stored on the movie', () => {
    expect(staleAggregates(app.db)).toEqual([]);

    const perMovie = app.db.all<{ ratings: number }>(sql`
      select count(r.user_id) as ratings from movies m left join ratings r on r.movie_id = m.id
      group by m.id
    `);
    expect(Math.min(...perMovie.map((row) => row.ratings))).toBeGreaterThanOrEqual(3);
    expect(Math.max(...perMovie.map((row) => row.ratings))).toBeLessThanOrEqual(25);
  });

  it('adds sample reviews, written by critics who rated the movie', () => {
    const rows = app.db.all<{ withoutRating: number; total: number }>(sql`
      select count(*) as total,
             sum(not exists (select 1 from ratings r
                             where r.movie_id = v.movie_id and r.user_id = v.user_id)) as withoutRating
      from reviews v
    `);
    expect(rows[0]!.total).toBeGreaterThanOrEqual(40);
    expect(rows[0]!.total).toBeLessThanOrEqual(80);
    expect(rows[0]!.withoutRating).toBe(0);
  });

  it('creates disabled critics whose password hash matches no password', async () => {
    const critics = app.db
      .select()
      .from(users)
      .where(sql`${users.email} like 'critic%@demo.local'`)
      .all();
    expect(critics).toHaveLength(CRITIC_COUNT);
    expect(critics.map((critic) => critic.email).sort()).toEqual(
      CRITIC_ACCOUNTS.map((critic) => critic.email),
    );

    const passwords = app.app.get(PasswordService);
    for (const critic of critics) {
      expect(critic).toMatchObject({ isDemo: true, role: 'member', disabledAt: expect.any(Date) });
    }
    const guesses = ['', TEST_PASSWORD, DEMO_MEMBER_PASSWORD, DEMO_EDITOR_PASSWORD, 'critic01'];
    for (const guess of guesses) {
      expect(await passwords.verify(critics[0]!.passwordHash, guess)).toBe(false);
    }
  });

  it('changes nothing on restart, and keeps edited and deleted movies as they are', async () => {
    const [edited, deleted] = app.db.select().from(movies).orderBy(asc(movies.id)).limit(2).all();
    app.db
      .update(movies)
      .set({ title: 'Edited by an editor' })
      .where(eq(movies.id, edited!.id))
      .run();
    app.db.update(movies).set({ deletedAt: new Date() }).where(eq(movies.id, deleted!.id)).run();

    const countsBefore = rowCounts(app.db);
    const updatedBefore = app.db
      .select({ id: movies.id, updatedAt: movies.updatedAt })
      .from(movies)
      .orderBy(asc(movies.id))
      .all();
    await app.close();

    app = await startSeedApp({ dataDir });

    expect(rowCounts(app.db)).toEqual(countsBefore);
    expect(
      app.db
        .select({ id: movies.id, updatedAt: movies.updatedAt })
        .from(movies)
        .orderBy(asc(movies.id))
        .all(),
    ).toEqual(updatedBefore);
    expect(app.db.select().from(movies).where(eq(movies.id, edited!.id)).get()?.title).toBe(
      'Edited by an editor',
    );
    expect(
      app.db.select().from(movies).where(eq(movies.id, deleted!.id)).get()?.deletedAt,
    ).toBeInstanceOf(Date);
    expect(app.logs.some((entry) => entry.message.includes('already applied'))).toBe(true);

    // The same work as a start: nothing to do, and quick.
    const summary = await app.app.get(SeedService).seed();
    expect(summary).toMatchObject({ catalogSeeded: false, moviesInserted: 0, accountsCreated: 0 });
    expect(summary.durationMs).toBeLessThan(1000);
  });
});

function fixtureMovie(id: string, title: string, overrides: Partial<SnapshotMovie> = {}) {
  return {
    id,
    imdbId: null,
    title,
    year: 1999,
    runtimeMinutes: 101,
    directors: [{ id: 'Q90000', name: 'Fixture Director' }],
    cast: [{ id: `${id}1`, name: `${title} Lead` }],
    genres: ['Drama'],
    languages: ['English'],
    countries: [],
    overview: `Overview of ${title}.`,
    poster: null,
    wikipediaUrl: null,
    sitelinks: 40,
    ...overrides,
  } satisfies SnapshotMovie;
}

describe('seeding a new snapshot version', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'movielib-seed-'));
  const first: SeedSnapshot = {
    version: 'fixture-1',
    movies: [fixtureMovie('Q90001', 'Alpha'), fixtureMovie('Q90002', 'Bravo')],
  };
  const second: SeedSnapshot = {
    version: 'fixture-2',
    movies: [
      fixtureMovie('Q90001', 'Alpha (renamed upstream)'),
      fixtureMovie('Q90002', 'Bravo'),
      fixtureMovie('Q90003', 'Charlie', { genres: ['Comedy', 'Romance'], sitelinks: 120 }),
    ],
  };
  let app: SeedApp | undefined;

  afterAll(async () => {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('inserts only the missing movies and leaves existing rows untouched', async () => {
    app = await startSeedApp({ dataDir, snapshot: first });
    const byKey = (key: string) =>
      app!.db.select().from(movies).where(eq(movies.wikidataId, key)).get();
    expect(rowCounts(app.db).movies).toBe(2);
    expect(byKey('Q90001')).toMatchObject({ language: 'English', country: null, posterUrl: null });

    app.db
      .update(movies)
      .set({ title: 'Alpha (edited)' })
      .where(eq(movies.wikidataId, 'Q90001'))
      .run();
    app.db
      .update(movies)
      .set({ deletedAt: new Date() })
      .where(eq(movies.wikidataId, 'Q90002'))
      .run();
    const alphaBefore = byKey('Q90001');
    const bravoBefore = byKey('Q90002');
    const ratingsBefore = rowCounts(app.db).ratings;
    await app.close();

    app = await startSeedApp({ dataDir, snapshot: second });

    expect(rowCounts(app.db).movies).toBe(3);
    expect(byKey('Q90001')).toEqual(alphaBefore);
    expect(byKey('Q90002')).toEqual(bravoBefore);
    const charlie = byKey('Q90003');
    expect(charlie).toMatchObject({ title: 'Charlie', deletedAt: null });
    expect(charlie!.ratingCount).toBeGreaterThanOrEqual(3);
    expect(rowCounts(app.db).ratings).toBe(ratingsBefore + charlie!.ratingCount);
    expect(staleAggregates(app.db)).toEqual([]);
    expect(seedVersion(app.db)).toBe('fixture-2');

    // The shared director is one person, matched on the Wikidata id.
    expect(
      app.db.select({ value: count() }).from(people).where(eq(people.wikidataId, 'Q90000')).get()
        ?.value,
    ).toBe(1);
    const charlieGenres = app.db
      .select({ genreId: movieGenres.genreId })
      .from(movieGenres)
      .where(eq(movieGenres.movieId, charlie!.id))
      .all();
    expect(charlieGenres.map((row) => row.genreId).sort((a, b) => a - b)).toEqual([4, 14]);
  });

  it('does not re-insert a removed movie while the snapshot version is unchanged', async () => {
    app!.db.delete(movies).where(eq(movies.wikidataId, 'Q90003')).run();
    await app!.close();

    app = await startSeedApp({ dataDir, snapshot: second });

    const titles = app.db.select().from(movies).orderBy(asc(movies.id)).all();
    expect(titles.map((movie) => movie.title)).toEqual(['Alpha (edited)', 'Bravo']);
  });
});
