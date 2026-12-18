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

/**
 * True when `error`, or an error in its `cause` chain, is an SQLite UNIQUE violation.
 * Drizzle wraps driver errors in DrizzleQueryError, with the SqliteError as `cause`.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && UNIQUE_VIOLATIONS.has(code)) {
      return true;
    }
    current = current.cause;
  }
  return false;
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

  return {
    type: 'about:blank',
    title: titleFor(HttpStatus.INTERNAL_SERVER_ERROR),
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    detail: 'Something went wrong on our side. Quote the request ID if you report it.',
    ...base,
  };
}
