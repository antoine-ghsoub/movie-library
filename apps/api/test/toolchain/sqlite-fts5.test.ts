// Regression test for the native SQLite build: catalog search relies on the FTS5 extension
// being compiled into better-sqlite3's bundled SQLite.
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('better-sqlite3', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
  });

  afterEach(() => {
    db.close();
  });

  it('supports FTS5 full-text search', () => {
    db.exec(
      `CREATE VIRTUAL TABLE docs USING fts5(title, tokenize = 'unicode61 remove_diacritics 2')`,
    );
    const insert = db.prepare('INSERT INTO docs (title) VALUES (?)');
    insert.run('Amélie');
    insert.run('Blade Runner');

    const rows = db.prepare('SELECT title FROM docs WHERE docs MATCH ?').all('amelie');

    expect(rows).toEqual([{ title: 'Amélie' }]);
  });
});
