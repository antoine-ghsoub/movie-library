import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import type { AppRequest } from './app-request.js';
import { ProblemException } from './problem.exception.js';
import { toProblem, violatedCheckConstraint } from './to-problem.js';

/**
 * Global exception filter: every error leaves the API as `application/problem+json` (RFC 9457).
 * Registered in configureApp(), so it also covers errors thrown by guards and pipes.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<AppRequest>();
    const response = http.getResponse<Response>();

    const problem = toProblem(exception, {
      instance: request.originalUrl.split('?')[0] ?? request.path,
      requestId: request.requestId,
    });

    // A ProblemException is an answer the code chose (such as "busy, retry later"), not a failure;
    // logging each one with its stack would only add load when the server is already flooded.
    if (problem.status >= 500 && !(exception instanceof ProblemException)) {
      // The full error goes to the log (with the request ID to correlate), never to the client.
      this.logger.error(
        `Unhandled error in request ${problem.requestId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    const constraint = violatedCheckConstraint(exception);
    if (constraint !== undefined) {
      // A 400 for the client, but a validation gap in a DTO: the name says which rule to add.
      this.logger.warn(
        `CHECK constraint ${constraint} failed in request ${problem.requestId}: ` +
          'a DTO let invalid input through',
      );
    }

    if (response.headersSent) {
      return;
    }
    if (exception instanceof ProblemException && exception.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    }
    response.status(problem.status).type('application/problem+json').json(problem);
  }
}
