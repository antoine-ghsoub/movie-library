import { HttpException } from '@nestjs/common';

export interface FieldError {
  path: string;
  message: string;
}

export interface ProblemOptions {
  status: number;
  detail?: string;
  /** Problem type URI; defaults to `about:blank`. */
  type?: string;
  errors?: FieldError[];
  /** Sent as the Retry-After header (seconds), for 429 and 503 answers. */
  retryAfterSeconds?: number;
}

/**
 * An HTTP error that carries RFC 9457 fields. Throw it when a plain Nest exception is not enough,
 * for example to return field errors:
 *
 *   throw new ProblemException({ status: 400, detail: 'Unknown genre',
 *     errors: [{ path: 'genreSlugs.1', message: 'unknown genre slug' }] });
 *
 * For the common cases the built-in exceptions are fine: `new NotFoundException('Movie not found')`
 * becomes a 404 problem whose `detail` is the message.
 */
export class ProblemException extends HttpException {
  readonly problemType: string;
  readonly errors: FieldError[] | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(options: ProblemOptions) {
    super(options.detail ?? '', options.status);
    this.problemType = options.type ?? 'about:blank';
    this.errors = options.errors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}
