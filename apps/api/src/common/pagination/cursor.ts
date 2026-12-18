import { HttpStatus } from '@nestjs/common';
import { ProblemException } from '../http/problem.exception.js';

/**
 * Keyset pagination cursor. A page is "rows after (value, id) in this sort order"; the client
 * gets it as an opaque string and sends it back unchanged.
 *
 * Wire format: base64url(JSON `{ "s": sort, "v": sort-column value, "id": row id }`).
 * It is not signed: a client that edits it only skips around in public data, and decodeCursor
 * validates every field before a repository puts it into a query (as a bound parameter).
 */
export type CursorValue = string | number | null;

export interface Cursor {
  /** Sort key the cursor was issued for, for example `popular` or `-year`. */
  sort: string;
  /** Value of the sort column in the last row of the previous page. */
  value: CursorValue;
  /** Id of that row: the tie-breaker that makes the order total. */
  id: number;
}

/** Long enough for any title, short enough that nobody can post a megabyte. */
const MAX_CURSOR_LENGTH = 1200;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function encodeCursor(cursor: Cursor): string {
  const payload = { s: cursor.sort, v: cursor.value, id: cursor.id };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function invalidCursor(message: string): ProblemException {
  return new ProblemException({
    status: HttpStatus.BAD_REQUEST,
    detail: 'The cursor is not valid for this list. Load the list again from the first page.',
    errors: [{ path: 'cursor', message }],
  });
}

function isCursorValue(value: unknown): value is CursorValue {
  return value === null || typeof value === 'string' || Number.isFinite(value);
}

/**
 * Decodes a cursor from a query string. Throws a 400 problem when it is malformed, or when it was
 * issued for a different sort than `expectedSort` (the client changed the sort but kept the cursor).
 */
export function decodeCursor(raw: string, expectedSort: string): Cursor {
  if (raw.length === 0 || raw.length > MAX_CURSOR_LENGTH || !BASE64URL.test(raw)) {
    throw invalidCursor('cursor is malformed');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor('cursor is malformed');
  }

  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw invalidCursor('cursor is malformed');
  }
  const { s, v, id, ...rest } = payload as Record<string, unknown>;
  if (
    typeof s !== 'string' ||
    !isCursorValue(v) ||
    !Number.isSafeInteger(id) ||
    (id as number) < 1 ||
    Object.keys(rest).length > 0
  ) {
    throw invalidCursor('cursor is malformed');
  }
  if (s !== expectedSort) {
    throw invalidCursor(`cursor was issued for sort "${s}", not "${expectedSort}"`);
  }
  return { sort: s, value: v, id: id as number };
}
