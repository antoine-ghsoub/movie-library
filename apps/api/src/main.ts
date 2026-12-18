import { NestFactory } from '@nestjs/core';
import { Logger as NestPinoLogger } from 'nestjs-pino';
import { pino, type Logger } from 'pino';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { loadConfig, type AppConfig } from './config/app-config.js';
import { aiModeOf } from './modules/health/health.service.js';
import { createLogDestination, createRootLogger } from './platform/logging.js';
import { armShutdownDeadline, exitOnUncaughtErrors } from './platform/process-lifecycle.js';
import { findSpaRoot } from './platform/static-site.js';

/** Validates the environment before anything else; the error names variables, never values. */
function loadConfigOrExit(): AppConfig {
  try {
    return loadConfig();
  } catch (error) {
    pino().fatal(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

async function start(config: AppConfig, logger: Logger): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    // Nest's start-up messages wait in a buffer until its logger is replaced with pino below.
    bufferLogs: true,
    // If the app cannot be built, throw (main() logs it through pino) instead of printing the
    // buffer with Nest's console logger and aborting the process.
    autoFlushLogs: false,
    abortOnError: false,
  });
  app.useLogger(app.get(NestPinoLogger));
  app.flushLogs();

  configureApp(app);
  // Runs the graceful shutdown on SIGTERM (docker stop) and SIGINT (Ctrl+C).
  app.enableShutdownHooks();
  armShutdownDeadline(logger);

  await app.listen(config.port, config.host);
  logger.info(
    {
      version: config.version,
      gitSha: config.gitSha,
      host: config.host,
      port: config.port,
      ai: aiModeOf(config),
      spa: findSpaRoot(config.webDist) !== null,
      dataDir: config.dataDir,
    },
    `Listening on http://${config.host}:${config.port}`,
  );
}

async function main(): Promise<void> {
  const config = loadConfigOrExit();
  // The process-level logger: it exists before the Nest app, so it can report the app failing
  // to start. Request and Nest logs go through the app's own logger (LoggingModule), with the
  // same settings.
  const logger = createRootLogger(config, createLogDestination(config));
  exitOnUncaughtErrors(logger);

  try {
    await start(config, logger);
  } catch (error) {
    logger.fatal({ err: error }, 'Failed to start');
    process.exit(1);
  }
}

await main();
