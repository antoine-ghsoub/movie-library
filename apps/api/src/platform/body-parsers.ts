import express, { type RequestHandler } from 'express';

/** Largest accepted request body. The biggest legitimate one, a 4,000-character review, is ~16 kB. */
const BODY_LIMIT = '100kb';

/**
 * The JSON and form body parsers with an explicit size limit, registered by configureApp(). Nest
 * then skips its own defaults (it looks for these parsers by name). A body over the limit is
 * rejected with 413 before any route runs; Nest's Express adapter turns body-parser's errors into
 * HttpExceptions, so the global filter answers it as problem+json.
 */
export function createBodyParsers(): RequestHandler[] {
  return [
    express.json({ limit: BODY_LIMIT }),
    express.urlencoded({ extended: false, limit: BODY_LIMIT }),
  ];
}
