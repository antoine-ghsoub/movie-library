import { createRequire } from 'node:module';
import type { Request, RequestHandler, Response } from 'express';
import { pino, type DestinationStream, type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { AppRequest } from '../common/http/app-request.js';
import type { AppConfig } from '../config/app-config.js';
import { DOCS_PATH, isUnderAny, PROBE_PATHS } from './paths.js';

/** Injection token for where log lines go. Tests override it with a stream to read the lines. */
export const LOG_DESTINATION = Symbol('LOG_DESTINATION');

/** Injection token for the process's root pino logger, built from config and LOG_DESTINATION. */
export const ROOT_LOGGER = Symbol('ROOT_LOGGER');

/**
 * Removed from every log line, wherever they appear (up to two levels deep), in case a header
 * or a request body ever ends up in a log call. The request serializer below already leaves
 * headers and bodies out, so this is the second line of defence.
 */
const SECRET_FIELDS = ['password', 'currentPassword', 'newPassword', 'token', 'apiKey'];
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...SECRET_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]),
];

/** Requests that get no "request completed" line. */
const UNLOGGED_PATHS = [...PROBE_PATHS, DOCS_PATH];

/**
 * Where log lines go: stdout as JSON, or through pino-pretty for a developer at a terminal.
 * Returns null under NODE_ENV=test: the suite boots dozens of apps in parallel and their request
 * lines would drown the test report. A test that asserts on logs overrides LOG_DESTINATION.
 */
export function createLogDestination(config: AppConfig): DestinationStream | null {
  if (config.nodeEnv === 'test') {
    return null;
  }
  // pino-pretty is a devDependency: it is absent from the production image, so it is only looked
  // up in development, and only for a terminal (piped output stays JSON for tools like jq).
  if (config.nodeEnv === 'development' && process.stdout.isTTY && canResolve('pino-pretty')) {
    return pino.transport({
      target: 'pino-pretty',
      options: { translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
    });
  }
  // Synchronous writes: a line logged just before process.exit() (a fatal error) is not lost.
  return pino.destination({ dest: 1, sync: true });
}

function canResolve(moduleName: string): boolean {
  try {
    createRequire(import.meta.url).resolve(moduleName);
    return true;
  } catch {
    return false;
  }
}

/** The root logger: level from LOG_LEVEL, ISO timestamps, secrets redacted. */
export function createRootLogger(config: AppConfig, destination: DestinationStream | null): Logger {
  if (destination === null) {
    return pino({ level: 'silent' });
  }
  return pino(
    {
      level: config.logLevel,
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACTED_PATHS },
    },
    destination,
  );
}

/** The parts of pino-http's serialized request and response that are kept. */
interface SerializedRequest {
  method: string;
  url: string;
}
interface SerializedResponse {
  statusCode: number;
}

/**
 * Express middleware writing one line per request when the response is finished:
 * `reqId`, `req.method`, `req.url` (the path only), `res.statusCode`, `responseTime` (ms) and,
 * for a signed-in user, `userId` and `role`. No headers, query strings or bodies: they can carry
 * personal data and secrets.
 *
 * It also sets `req.log`, which nestjs-pino binds to the request so that Nest logs written while
 * handling it carry the same `reqId`.
 */
export function createHttpLogger(logger: Logger): RequestHandler {
  return pinoHttp<Request, Response>({
    logger,
    // Reuse the ID of the request ID middleware (also sent back as X-Request-Id).
    genReqId: (request) => (request as AppRequest).requestId,
    // Logs written while handling the request carry only `reqId`, not the whole request.
    quietReqLogger: true,
    serializers: {
      req: (request: SerializedRequest) => ({
        method: request.method,
        url: request.url.split('?')[0],
      }),
      res: (response: SerializedResponse) => ({ statusCode: response.statusCode }),
    },
    // Evaluated again when the response is finished, by which time SessionGuard has run.
    customProps: (request) => {
      const user = (request as AppRequest).user;
      return user ? { userId: user.id, role: user.role } : {};
    },
    customLogLevel: (_request, response, error) =>
      error !== undefined || response.statusCode >= 500 ? 'error' : 'info',
    // On a 5xx, pino-http attaches an Error it makes up ("failed with status code 500"), whose
    // stack trace only points into pino-http. The real error is logged by ProblemDetailsFilter.
    customErrorObject: (
      _request,
      _response,
      _error,
      value: { res: unknown; responseTime: number },
    ) => ({ res: value.res, responseTime: value.responseTime }),
    autoLogging: { ignore: (request) => isUnderAny(request.path, UNLOGGED_PATHS) },
  });
}
