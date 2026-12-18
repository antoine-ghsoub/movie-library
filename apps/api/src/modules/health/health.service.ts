import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import type { AiMode, HealthResponse, ReadyResponse } from './health.dto.js';
import { HealthRepository } from './health.repository.js';

/**
 * How the AI search runs with this configuration: the real endpoint when AI_API_URL is set,
 * otherwise the fake adapter, which production never falls back to.
 */
export function aiModeOf(config: Pick<AppConfig, 'ai' | 'nodeEnv'>): AiMode {
  if (config.ai !== null) {
    return 'live';
  }
  return config.nodeEnv === 'production' ? 'disabled' : 'fake';
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly repository: HealthRepository,
  ) {}

  /** Liveness: answers as long as the process runs. Touches nothing else, the database included. */
  liveness(): HealthResponse {
    return {
      status: 'ok',
      version: this.config.version,
      gitSha: this.config.gitSha,
      builtAt: this.config.buildTime,
      uptimeS: Math.floor(process.uptime()),
    };
  }

  /**
   * Readiness: the database answers, and the seed has been applied unless seeding is switched
   * off (SEED_ON_START=false, where an empty catalog is expected).
   */
  readiness(): ReadyResponse {
    const { db, seeded } = this.checkDatabase();
    const ready = db === 'ok' && (seeded || !this.config.seedOnStart);
    return {
      status: ready ? 'ready' : 'starting',
      db,
      seeded,
      ai: aiModeOf(this.config),
      version: this.config.version,
      gitSha: this.config.gitSha,
    };
  }

  private checkDatabase(): Pick<ReadyResponse, 'db' | 'seeded'> {
    try {
      this.repository.ping();
      return { db: 'ok', seeded: this.repository.hasSeedVersion() };
    } catch (error) {
      this.logger.warn(`Readiness check: database unavailable (${String(error)})`);
      return { db: 'error', seeded: false };
    }
  }
}
