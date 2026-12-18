import { STATUS_CODES } from 'node:http';
import { HttpException, HttpStatus } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { FieldError } from './problem.exception.js';
import { ProblemException } from './problem.exception.js';

/** The JSON body of an error response. ProblemDto documents the same shape for Swagger. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance: string;
  requestId: string;
  errors?: FieldError[];
}

interface RequestInfo {
  /** Request path, without the query string. */
  instance: string;
  requestId: string;
}

/** better-sqlite3 error codes for "this row already exists". */
const UNIQUE_VIOLATIONS = new Set(['SQLITE_CONSTRAINT_UNIQUE', 'SQLITE_CONSTRAINT_PRIMARYKEY']);
const CHECK_VIOLATIONS = new Set(['SQLITE_CONSTRAINT_CHECK']);
/** SQLite's message for a CHECK violation names the constraint (or its expression if unnamed). */
const CHECK_MESSAGE = /^CHECK constraint failed: (.+)$/;

/**
 * The first error in the `cause` chain of `error` (itself included) whose SQLite code is one of
 * `codes`. Drizzle wraps driver errors in DrizzleQueryError, with the SqliteError as `cause`.
 */
function findSqliteError(error: unknown, codes: ReadonlySet<string>): Error | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && codes.has(code)) {
      return current;
    }
    current = current.cause;
  }
  return undefined;
}

/** True when `error`, or an error in its `cause` chain, is an SQLite UNIQUE violation. */
export function isUniqueViolation(error: unknown): boolean {
  return findSqliteError(error, UNIQUE_VIOLATIONS) !== undefined;
}

/**
 * The name of the CHECK constraint that `error` (or an error in its `cause` chain) violated, or
 * undefined when it is not a CHECK violation. The DTOs are meant to reject such input first, so
 * one that reaches the database is a validation gap: the caller logs the name to find it.
 */
export function violatedCheckConstraint(error: unknown): string | undefined {
  const violation = findSqliteError(error, CHECK_VIOLATIONS);
  if (!violation) {
    return undefined;
  }
  return CHECK_MESSAGE.exec(violation.message)?.[1] ?? 'unknown';
}

function titleFor(status: number): string {
  return STATUS_CODES[status] ?? 'Error';
}

/** The message an HttpException was created with, unless it is just the default status text. */
function detailOf(exception: HttpException, title: string): string | undefined {
  const response = exception.getResponse();
  const message =
    typeof response === 'string' ? response : (response as { message?: unknown }).message;
  if (Array.isArray(message)) {
    return message.join('; ');
  }
  if (typeof message === 'string' && message !== '' && message !== title) {
    return message;
  }
  return undefined;
}

/**
 * Maps any thrown value to a problem. Pure, so every branch is unit-tested.
 * Unknown errors become an opaque 500: their message may contain SQL or file paths.
 */
export function toProblem(exception: unknown, request: RequestInfo): Problem {
  const base = { instance: request.instance, requestId: request.requestId };

  if (exception instanceof ProblemException) {
    const status = exception.getStatus();
    const detail = exception.message || undefined;
    return {
      type: exception.problemType,
      title: titleFor(status),
      status,
      ...(detail ? { detail } : {}),
      ...base,
      ...(exception.errors ? { errors: exception.errors } : {}),
    };
  }

  if (exception instanceof ThrottlerException) {
    return {
      type: 'about:blank',
      title: titleFor(HttpStatus.TOO_MANY_REQUESTS),
      status: HttpStatus.TOO_MANY_REQUESTS,
      detail: 'Too many requests. Wait a moment and try again (see the Retry-After header).',
      ...base,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const title = titleFor(status);
    const detail = detailOf(exception, title);
    return { type: 'about:blank', title, status, ...(detail ? { detail } : {}), ...base };
  }

  if (isUniqueViolation(exception)) {
    return {
      type: 'about:blank',
      title: titleFor(HttpStatus.CONFLICT),
      status: HttpStatus.CONFLICT,
      detail: 'This conflicts with an existing record.',
      ...base,
    };
  }

  // A safety net: input the DTOs let through but the schema refuses is the client's error.
  // The detail stays generic, because the constraint names columns.
  if (violatedCheckConstraint(exception) !== undefined) {
    return {
      type: 'about:blank',
      title: titleFor(HttpStatus.BAD_REQUEST),
      status: HttpStatus.BAD_REQUEST,
      detail: 'The request does not satisfy a data constraint.',
      ...base,
    };
  }

  return {
    type: 'about:blank',
    title: titleFor(HttpStatus.INTERNAL_SERVER_ERROR),
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    detail: 'Something went wrong on our side. Quote the request ID if you report it.',
    ...base,
  };
}
