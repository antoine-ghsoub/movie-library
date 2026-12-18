import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { Express, NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { SESSION_SECURITY } from './common/auth/access.decorators.js';
import { ProblemDetailsFilter } from './common/http/problem-details.filter.js';
import { requestIdMiddleware } from './common/http/request-id.js';
import { createValidationPipe } from './common/http/validation.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';
import { createBodyParsers } from './platform/body-parsers.js';
import { applyServerTimeouts } from './platform/http-server.js';
import { createHttpLogger, ROOT_LOGGER } from './platform/logging.js';
import { API_PATH } from './platform/paths.js';
import { createSecurityHeaders } from './platform/security-headers.js';
import { createStaticSite, findSpaRoot } from './platform/static-site.js';

export const API_PREFIX = 'api/v1';

/** Routes served at the root instead of under API_PREFIX. */
const UNPREFIXED_ROUTES = ['health', 'ready'];

/**
 * Application-wide HTTP setup. main.ts, the OpenAPI script and the integration tests all
 * call this, so tests exercise exactly the configuration that runs in production.
 *
 * Express runs the middleware below in the order it is registered, before Nest's routes.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);

  // Behind one reverse proxy, trust its X-Forwarded-* headers (client IP for the rate limiter,
  // host for the CSRF origin check). `1` trusts exactly one hop, so clients cannot spoof it.
  const express = app.getHttpAdapter().getInstance() as Express;
  express.set('trust proxy', config.trustProxy ? 1 : false);
  express.disable('x-powered-by');
  applyServerTimeouts(app.getHttpServer() as Server);

  // First, so that every log line and error response can carry the request ID.
  app.use(requestIdMiddleware);
  app.use(createSecurityHeaders(config));
  // API answers depend on the session and change with every write: no browser or proxy cache may
  // keep them. Set before routing, so that error answers (401, 404, 429...) carry it too.
  app.use(API_PATH, noStore);
  const spaRoot = findSpaRoot(config.webDist);
  if (spaRoot !== null) {
    app.use(createStaticSite(spaRoot));
  }
  // After the static site, so that requests for the SPA's files are not logged.
  app.use(createHttpLogger(app.get<Logger>(ROOT_LOGGER)));
  app.use(cookieParser());
  app.use(...createBodyParsers());

  app.setGlobalPrefix(API_PREFIX, { exclude: UNPREFIXED_ROUTES });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ProblemDetailsFilter());
  setupSwaggerUi(app, createOpenApiDocument(app));
}

function noStore(_request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Cache-Control', 'no-store');
  next();
}

/** Builds the OpenAPI document from the controllers and DTOs registered in the app. */
export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Movie Library API')
    .setDescription(
      [
        'REST API for the movie library.',
        '',
        '- Sign-in uses an HttpOnly session cookie set by `POST /auth/login` or `/auth/register`.',
        '- Every POST, PUT, PATCH and DELETE must send `X-Requested-With: XMLHttpRequest` (CSRF).',
        '- Errors are `application/problem+json` (RFC 9457) with a `requestId`.',
        '- Lists are keyset-paginated: pass `nextCursor` back as `cursor`.',
        '- `x-access` on each operation is the minimum role: public, member, editor or admin.',
      ].join('\n'),
    )
    // The version of the API contract, not of the build: keeps the generated file stable.
    .setVersion('1')
    .addCookieAuth('sid', { type: 'apiKey', in: 'cookie', name: 'sid' }, SESSION_SECURITY)
    .build();

  return SwaggerModule.createDocument(app, config, {
    // Handler names are unique across controllers and become the client's operation names.
    operationIdFactory: (_controllerKey, methodKey) => methodKey,
  });
}

/** Serves Swagger UI at /docs and the raw document at /docs/openapi.json. */
export function setupSwaggerUi(app: INestApplication, document: OpenAPIObject): void {
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs/openapi.json',
    yamlDocumentUrl: 'docs/openapi.yaml',
  });
}
