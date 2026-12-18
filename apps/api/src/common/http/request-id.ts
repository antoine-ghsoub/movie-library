import { randomUUID } from 'node:crypto';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { AppRequest } from './app-request.js';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** A client or proxy may send its own ID; it is kept only if it is short and harmless in logs. */
const WELL_FORMED_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Express middleware, registered first in configureApp(): gives every request an ID, honouring a
 * well-formed incoming X-Request-Id, and echoes it in the response header.
 */
export function requestIdMiddleware(request: Request, response: Response, next: NextFunction) {
  const incoming = request.get(REQUEST_ID_HEADER);
  const requestId =
    incoming !== undefined && WELL_FORMED_ID.test(incoming) ? incoming : randomUUID();

  (request as AppRequest).requestId = requestId;
  response.setHeader(REQUEST_ID_HEADER, requestId);
  next();
}

/** Handler parameter decorator: the current request ID (for audit entries). */
export const RequestId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest<AppRequest>().requestId,
);
