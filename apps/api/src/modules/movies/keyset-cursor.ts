import { HttpStatus } from '@nestjs/common';
import { ProblemException } from '../../common/http/problem.exception.js';
import { decodeCursor, type Cursor } from '../../common/pagination/cursor.js';

/** JavaScript type of a sort column's values, as they travel inside a cursor. */
export type CursorValueType = 'number' | 'string';

/** A decoded cursor whose value is known to be a number or a string (never null). */
export interface KeysetCursor extends Cursor {
  value: number | string;
}

/**
 * decodeCursor, plus a check that the cursor's value has the type of the sort column. A cursor
 * edited to carry `"v": null` or a string for a numeric column would otherwise reach the keyset
 * comparison, where SQLite compares NULL and text by its own rules and silently returns nonsense.
 */
export function decodeKeysetCursor(
  raw: string,
  sort: string,
  valueType: CursorValueType,
): KeysetCursor {
  const cursor = decodeCursor(raw, sort);
  const { value } = cursor;
  if (value === null || typeof value !== valueType) {
    throw new ProblemException({
      status: HttpStatus.BAD_REQUEST,
      detail: 'The cursor is not valid for this list. Load the list again from the first page.',
      errors: [{ path: 'cursor', message: 'cursor is malformed' }],
    });
  }
  return { ...cursor, value };
}
