import { Injectable, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { AppRequest } from '../common/http/app-request.js';
import { toProblem } from '../common/http/to-problem.js';

/** Answers a request nothing else handled with a problem+json 404. */
function sendNotFoundProblem(request: Request, response: Response): void {
  const instance = request.originalUrl.split('?')[0] ?? request.path;
  const problem = toProblem(new NotFoundException(`Cannot ${request.method} ${instance}`), {
    instance,
    requestId: (request as AppRequest).requestId,
  });
  response.status(problem.status).type('application/problem+json').json(problem);
}

/**
 * Nest answers unknown paths under the global prefix (/api/v1) and the probe paths with a
 * problem+json 404, but leaves every other path to Express, whose default 404 is an HTML page.
 * This appends a last handler for those (/api/v2, /missing.png, any path when the SPA is not
 * served), so that no 404 is ever HTML.
 *
 * It must come after every route, and Nest registers routes in init(): onApplicationBootstrap
 * is the first hook that runs after that.
 */
@Injectable()
export class NotFoundFallback implements OnApplicationBootstrap {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onApplicationBootstrap(): void {
    this.adapterHost.httpAdapter.use(sendNotFoundProblem);
  }
}
