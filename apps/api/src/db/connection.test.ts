import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GENRES } from '../common/domain.js';
import { closeDatabase, openDatabase, type OpenDatabase } from './connection.js';
import { genres, movies, users } from './schema.js';

describe('openDatabase', () => {
  let dir: string;
  let filePath: string;
  let handle: OpenDatabase;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'movielib-db-'));
    // A nested directory that does not exist yet: openDatabase must create it.
    filePath = join(dir, 'nested', 'app.db');
    handle = openDatabase(filePath);
  });

  afterEach(() => {
    if (handle.sqlite.open) {
      closeDatabase(handle.sqlite);
    }
    rmSync(dir, { recursive: true, force: true });
  });

  const insertMovie = (values: Partial<typeof movies.$inferInsert> = {}) =>
    handle.db
      .insert(movies)
      .values({ title: 'Amélie', year: 2001, overview: 'A shy waitress in Montmartre.', ...values })
      .returning()
      .get();

  const search = (query: string) =>
    handle.sqlite
      .prepare('SELECT rowid AS id FROM movies_fts WHERE movies_fts MATCH ? ORDER BY rowid')
      .all(query)
      .map((row) => (row as { id: number }).id);

  it('applies the connection pragmas', () => {
    const pragma = (name: string) => handle.sqlite.pragma(name, { simple: true });

    expect(pragma('journal_mode')).toBe('wal');
    expect(pragma('foreign_keys')).toBe(1);
    expect(pragma('synchronous')).toBe(1); // NORMAL
    expect(pragma('busy_timeout')).toBe(5000);
    expect(pragma('journal_size_limit')).toBe(16777216);
  });

  it('inserts exactly the fixed genre list, with ids in order', () => {
    const rows = handle.db.select().from(genres).orderBy(asc(genres.id)).all();

    expect(rows).toEqual(GENRES.map((genre, index) => ({ id: index + 1, ...genre })));
  });

  it('is idempotent: opening an existing database applies no migration twice', () => {
    closeDatabase(handle.sqlite);

    handle = openDatabase(filePath);

    expect(handle.db.select().from(genres).all()).toHaveLength(GENRES.length);
  });

  it('fills timestamps with the current time in milliseconds', () => {
    const before = Date.now();
    const movie = insertMovie();

    expect(movie.createdAt).toBeInstanceOf(Date);
    expect(movie.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(movie.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('enforces CHECK constraints', () => {
    expect(() => insertMovie({ year: 1700 })).toThrow(/CHECK constraint failed: movies_year_range/);
    expect(() =>
      handle.db
        .insert(users)
        .values({ email: 'Mixed@Example.com', displayName: 'X', passwordHash: 'h' })
        .run(),
    ).toThrow(/users_email_lowercase/);
  });

  describe('movies_fts', () => {
    it('indexes inserted movies, ignoring case and accents', () => {
      const movie = insertMovie({ peopleText: 'Jean-Pierre Jeunet Audrey Tautou' });

      expect(search('amelie')).toEqual([movie.id]);
      expect(search('AUDREY')).toEqual([movie.id]);
      expect(search('"mont"*')).toEqual([movie.id]);
    });

    it('follows title updates and removes deleted movies', () => {
      const movie = insertMovie();

      handle.db
        .update(movies)
        .set({ title: 'Le Fabuleux Destin' })
        .where(eq(movies.id, movie.id))
        .run();
      expect(search('amelie')).toEqual([]);
      expect(search('fabuleux')).toEqual([movie.id]);

      handle.db.delete(movies).where(eq(movies.id, movie.id)).run();
      expect(search('fabuleux')).toEqual([]);
    });

    it('keeps soft-deleted movies in the index (queries filter deleted_at)', () => {
      const movie = insertMovie();

      handle.db.update(movies).set({ deletedAt: new Date() }).where(eq(movies.id, movie.id)).run();

      expect(search('amelie')).toEqual([movie.id]);
    });

    it('stays consistent with the content table', () => {
      const movie = insertMovie();
      handle.db
        .update(movies)
        .set({ ratingAvg: 7.5, ratingCount: 2 })
        .where(eq(movies.id, movie.id))
        .run();

      // Raises SQLITE_CORRUPT_VTAB if the index and the content table disagree.
      expect(() =>
        handle.sqlite
          .prepare("INSERT INTO movies_fts (movies_fts) VALUES ('integrity-check')")
          .run(),
      ).not.toThrow();
    });
  });
});
