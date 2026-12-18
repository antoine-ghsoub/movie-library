import type { Problem, ProblemFieldError } from '@/api/types';

interface ApiErrorInit {
  status: number;
  problem?: Problem | null;
  requestId?: string | null;
  retryAfterSeconds?: number | null;
  message?: string;
  cause?: unknown;
}

/**
 * Every failed API call, thrown by `unwrap` (see src/api/client.ts):
 * - an error answer from the server, with its problem+json body in `problem`;
 * - `status` 0 when there was no answer at all (offline, server down).
 * A cancelled request (React Query aborting a stale query) is not wrapped: its AbortError
 * passes through unchanged so React Query can recognise it.
 */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  /** HTTP status, or 0 when the server could not be reached. */
  readonly status: number;
  /** The problem+json body; null when the answer had none (or there was no answer). */
  readonly problem: Problem | null;
  /** Quote this in bug reports; it matches the server's log line. */
  readonly requestId: string | null;
  /** From the Retry-After header of a 429 answer. */
  readonly retryAfterSeconds: number | null;

  constructor({
    status,
    problem = null,
    requestId,
    retryAfterSeconds = null,
    message,
    cause,
  }: ApiErrorInit) {
    super(message ?? problem?.detail ?? problem?.title ?? defaultMessage(status), { cause });
    this.status = status;
    this.problem = problem;
    this.requestId = requestId ?? problem?.requestId ?? null;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** Field validation errors of a 400 answer; a path may appear more than once. */
  get fieldErrors(): ProblemFieldError[] {
    return this.problem?.errors ?? [];
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function defaultMessage(status: number): string {
  return status === 0
    ? 'The server could not be reached.'
    : `Request failed with status ${status}.`;
}

function isProblem(body: unknown): body is Problem {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { status?: unknown }).status === 'number' &&
    typeof (body as { title?: unknown }).title === 'string'
  );
}

/** Seconds from a Retry-After header (seconds or an HTTP date); null when absent or invalid. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, Math.ceil((date - now) / 1000));
}

/** Builds the ApiError for an error answer; `body` is what openapi-fetch parsed from it. */
export function apiErrorFromResponse(response: Response, body: unknown): ApiError {
  return new ApiError({
    status: response.status,
    problem: isProblem(body) ? body : null,
    requestId: response.headers.get('X-Request-Id'),
    retryAfterSeconds: parseRetryAfter(response.headers.get('Retry-After')),
  });
}
