import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import type { AppRequest } from './app-request.js';
import { toProblem } from './to-problem.js';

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

    if (problem.status >= 500) {
      // The full error goes to the log (with the request ID to correlate), never to the client.
      this.logger.error(
        `Unhandled error in request ${problem.requestId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (response.headersSent) {
      return;
    }
    response.status(problem.status).type('application/problem+json').json(problem);
  }
}
