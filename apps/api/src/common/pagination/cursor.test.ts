import { describe, expect, it } from 'vitest';
import { ProblemException } from '../http/problem.exception.js';
import { decodeCursor, encodeCursor, type Cursor } from './cursor.js';

const encodeRaw = (payload: unknown) =>
  Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');

function decodeError(raw: string, sort = 'popular'): ProblemException {
  try {
    decodeCursor(raw, sort);
  } catch (error) {
    if (error instanceof ProblemException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected decodeCursor to throw');
}

describe('cursor codec', () => {
  it.each<Cursor>([
    { sort: 'popular', value: 1234, id: 7 },
    { sort: '-rating', value: 7.25, id: 99 },
    { sort: 'title', value: 'Amélie — « Le Fabuleux » 🎬', id: 3 },
    { sort: 'relevance', value: -12.5, id: 1 },
    { sort: 'year', value: null, id: 42 },
  ])('round-trips %o', (cursor) => {
    const raw = encodeCursor(cursor);

    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(raw, cursor.sort)).toEqual(cursor);
  });

  it('uses the documented wire format { s, v, id }', () => {
    const raw = encodeCursor({ sort: 'year', value: 1999, id: 5 });

    expect(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))).toEqual({
      s: 'year',
      v: 1999,
      id: 5,
    });
  });

  it('rejects a cursor issued for another sort, naming both sorts', () => {
    const raw = encodeCursor({ sort: 'year', value: 1999, id: 5 });

    const error = decodeError(raw, '-year');

    expect(error.getStatus()).toBe(400);
    expect(error.errors).toEqual([
      { path: 'cursor', message: 'cursor was issued for sort "year", not "-year"' },
    ]);
  });

  it.each([
    ['empty', ''],
    ['not base64url', 'abc+/=='],
    ['not JSON', Buffer.from('not json').toString('base64url')],
    ['a JSON array', encodeRaw([1, 2, 3])],
    ['JSON null', encodeRaw(null)],
    ['a JSON string', encodeRaw('popular')],
    ['missing id', encodeRaw({ s: 'popular', v: 1 })],
    ['missing sort', encodeRaw({ v: 1, id: 1 })],
    ['id zero', encodeRaw({ s: 'popular', v: 1, id: 0 })],
    ['negative id', encodeRaw({ s: 'popular', v: 1, id: -4 })],
    ['fractional id', encodeRaw({ s: 'popular', v: 1, id: 1.5 })],
    ['id as a string', encodeRaw({ s: 'popular', v: 1, id: '1' })],
    ['unsafe id', encodeRaw({ s: 'popular', v: 1, id: 2 ** 60 })],
    ['object value', encodeRaw({ s: 'popular', v: { $gt: 1 }, id: 1 })],
    ['array value', encodeRaw({ s: 'popular', v: [1], id: 1 })],
    ['boolean value', encodeRaw({ s: 'popular', v: true, id: 1 })],
    ['extra keys', encodeRaw({ s: 'popular', v: 1, id: 1, admin: true })],
    ['too long', 'A'.repeat(1201)],
  ])('rejects a cursor that is %s with a 400 on `cursor`', (_label, raw) => {
    const error = decodeError(raw);

    expect(error.getStatus()).toBe(400);
    expect(error.errors).toEqual([{ path: 'cursor', message: 'cursor is malformed' }]);
  });

  it('rejects a missing value key (v must be present, even if null)', () => {
    expect(decodeError(encodeRaw({ s: 'popular', id: 1 })).getStatus()).toBe(400);
  });
});
