import { Module } from '@nestjs/common';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { Logger } from 'pino';
import { APP_CONFIG } from '../config/app-config.js';
import { createLogDestination, createRootLogger, LOG_DESTINATION, ROOT_LOGGER } from './logging.js';

/**
 * Structured logging with pino.
 *
 * - ROOT_LOGGER is the one pino logger of the app. configureApp() mounts the request logger
 *   built on it (createHttpLogger) as plain Express middleware, so its position relative to the
 *   static site and the body parser is explicit.
 * - nestjs-pino provides `Logger`, which main.ts installs with `app.useLogger()` so that Nest's
 *   own messages go through pino too. `useExisting` tells it to reuse the request logger set up
 *   by configureApp instead of mounting a second pino-http.
 */
@Module({
  imports: [
    LoggerModule.forRootAsync({
      providers: [
        { provide: LOG_DESTINATION, inject: [APP_CONFIG], useFactory: createLogDestination },
        {
          provide: ROOT_LOGGER,
          inject: [APP_CONFIG, LOG_DESTINATION],
          useFactory: createRootLogger,
        },
      ],
      inject: [ROOT_LOGGER],
      useFactory: (logger: Logger): Params => ({ pinoHttp: { logger }, useExisting: true }),
    }),
  ],
})
export class LoggingModule {}
