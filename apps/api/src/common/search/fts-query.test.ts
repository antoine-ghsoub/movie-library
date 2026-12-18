import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toFtsQuery } from './fts-query.js';

describe('toFtsQuery', () => {
  it.each([
    ['blade runner', '"blade" "runner"*'],
    ['  Blade   Runn ', '"Blade" "Runn"*'],
    ['alien', '"alien"*'],
    ['2001', '"2001"*'],
    ["Schindler's List", '"Schindler" "s" "List"*'],
    ['Amélie', '"Amélie"*'],
    ['千と千尋の神隠し', '"千と千尋の神隠し"*'],
    ['Ｂｌａｄｅ', '"Blade"*'], // full-width letters, folded by NFKC
  ])('%j -> %j', (input, expected) => {
    expect(toFtsQuery(input)).toBe(expected);
  });

  it.each([
    ['quotes', '"blade" runner"', '"blade" "runner"*'],
    ['NEAR', 'NEAR(blade runner, 5)', '"NEAR" "blade" "runner" "5"*'],
    ['boolean operators', 'alien OR NOT predator AND', '"alien" "OR" "NOT" "predator" "AND"*'],
    ['prefix star', 'bla* *', '"bla"*'],
    ['column filter', 'title:alien', '"title" "alien"*'],
    ['column set', '{title overview}: alien', '"title" "overview" "alien"*'],
    ['initial token', '^alien', '"alien"*'],
    ['parentheses', '((alien))', '"alien"*'],
    ['SQL', `'); DROP TABLE movies; --`, '"DROP" "TABLE" "movies"*'],
  ])('neutralises %s', (_label, input, expected) => {
    expect(toFtsQuery(input)).toBe(expected);
  });

  it.each(['', '   ', '***', '""', '()', ':', '-- ;', '\u0000\u0001'])(
    'returns null when nothing searchable is left: %j',
    (input) => {
      expect(toFtsQuery(input)).toBeNull();
    },
  );

  it('caps very long input at 8 tokens', () => {
    const query = toFtsQuery('word '.repeat(10_000));

    expect(query).toBe(`${'"word" '.repeat(7)}"word"*`);
  });

  it('caps the input length before tokenising (one huge token stays bounded)', () => {
    const query = toFtsQuery('a'.repeat(100_000)) ?? '';

    expect(query.length).toBeLessThanOrEqual(200 + 3);
  });

  describe('against a real FTS5 table', () => {
    let db: Database.Database;

    beforeAll(() => {
      db = new Database(':memory:');
      db.exec(`CREATE VIRTUAL TABLE docs USING fts5(
        title, body, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3')`);
      const insert = db.prepare('INSERT INTO docs (title, body) VALUES (?, ?)');
      insert.run('Amélie', 'A shy waitress in Montmartre');
      insert.run('Blade Runner', 'Replicants and a near future');
      insert.run("Schindler's List", 'NOT a comedy');
    });

    afterAll(() => {
      db.close();
    });

    const search = (input: string) => {
      const match = toFtsQuery(input);
      return match === null
        ? []
        : db
            .prepare('SELECT title FROM docs WHERE docs MATCH ? ORDER BY rowid')
            .all(match)
            .map((row) => (row as { title: string }).title);
    };

    it('matches accent-insensitively and by prefix', () => {
      expect(search('amel')).toEqual(['Amélie']);
      expect(search('blade run')).toEqual(['Blade Runner']);
    });

    it('treats operator words as plain words', () => {
      expect(search('near')).toEqual(['Blade Runner']);
      expect(search('NOT comedy')).toEqual(["Schindler's List"]);
    });

    it.each([
      '"',
      '"""',
      'a"b',
      'NEAR(',
      'NEAR(a b',
      'a OR',
      'AND',
      '*',
      'a**',
      '^',
      ':',
      'title:',
      '{',
      '}',
      '(',
      ')',
      '-a',
      '+a',
      "' OR 1=1 --",
      '\\',
      '\u202e', // right-to-left override
      '😀 emoji',
      'é'.normalize('NFD'),
      'x'.repeat(5000),
      '"; DROP TABLE docs; --',
    ])('never produces an FTS5 syntax error: %j', (input) => {
      expect(() => search(input)).not.toThrow();
    });
  });
});
