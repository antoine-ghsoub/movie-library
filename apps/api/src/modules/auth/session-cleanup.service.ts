import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { SessionService } from '../../common/auth/session.service.js';

export const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Deletes expired sessions at start-up and then every hour. Sign-ins also delete them, but a
 * server nobody signs in to would otherwise keep every expired row.
 */
@Injectable()
export class SessionCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SessionCleanupService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly sessions: SessionService) {}

  onApplicationBootstrap(): void {
    this.deleteExpired();
    this.timer = setInterval(() => this.deleteExpired(), SESSION_CLEANUP_INTERVAL_MS);
    // The timer alone must not keep the process alive (tests, scripts, a graceful stop).
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private deleteExpired(): void {
    try {
      const deleted = this.sessions.deleteExpired();
      if (deleted > 0) {
        this.logger.log(`Deleted ${deleted} expired sessions`);
      }
    } catch (error) {
      // A failed run (for example a busy database) is retried at the next tick, not fatal.
      this.logger.error(
        'Expired-session cleanup failed',
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
