import type { Logger } from 'pino';

/** How long the graceful shutdown may take before the process exits anyway. */
export const SHUTDOWN_DEADLINE_MS = 10_000;

/**
 * An error nobody caught means the process is in an unknown state: log it at fatal and exit
 * non-zero, and let the container runtime restart the app. SQLite's WAL makes the abrupt exit safe.
 */
export function exitOnUncaughtErrors(logger: Logger): void {
  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Uncaught exception');
    process.exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'Unhandled promise rejection');
    process.exit(1);
  });
}

/**
 * Nest runs the graceful shutdown on SIGTERM and SIGINT (enableShutdownHooks): the server stops
 * accepting connections and closes idle keep-alive ones, requests in flight finish (answered
 * with `Connection: close`), then the database is checkpointed and closed. This logs the start
 * of it and is the safety net if it hangs.
 *
 * `once`: Nest re-raises the signal when it is done, and a listener still attached would stop
 * that signal from ending the process.
 */
export function armShutdownDeadline(logger: Logger, deadlineMs = SHUTDOWN_DEADLINE_MS): void {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      logger.info({ signal }, 'Shutting down');
      // unref(): the timer must not be what keeps a finished shutdown from exiting.
      setTimeout(() => {
        logger.fatal(`Graceful shutdown did not finish within ${deadlineMs / 1000} s; exiting`);
        process.exit(1);
      }, deadlineMs).unref();
    });
  }
}
