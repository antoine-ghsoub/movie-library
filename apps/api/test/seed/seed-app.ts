// Boots the app for the seed tests. Unlike createTestApp, it keeps the data directory between
// boots (so a test can "restart" the app on the same database), can replace the bundled movie
// snapshot with a small fixture, and captures what the app logs.
import type { INestApplication, LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { PASSWORD_HASH_OPTIONS } from '../../src/common/auth/password.service.js';
import { APP_CONFIG, loadConfig } from '../../src/config/app-config.js';
import type { AppDatabase } from '../../src/db/connection.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { SEED_SNAPSHOT_LOADER, type SeedSnapshot } from '../../src/seed/seed-snapshot.js';
import { TEST_HASH_OPTIONS } from '../helpers/create-test-app.js';

export interface LogEntry {
  level: 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';
  message: string;
  context: string | undefined;
}

/** A Nest logger that records every entry instead of printing it. */
class CapturingLogger implements LoggerService {
  readonly entries: LogEntry[] = [];

  log(message: unknown, context?: string) {
    this.add('log', message, context);
  }
  error(message: unknown, _trace?: string, context?: string) {
    this.add('error', message, context);
  }
  warn(message: unknown, context?: string) {
    this.add('warn', message, context);
  }
  debug(message: unknown, context?: string) {
    this.add('debug', message, context);
  }
  verbose(message: unknown, context?: string) {
    this.add('verbose', message, context);
  }
  fatal(message: unknown, context?: string) {
    this.add('fatal', message, context);
  }

  private add(level: LogEntry['level'], message: unknown, context: string | undefined) {
    this.entries.push({ level, message: String(message), context });
  }
}

export interface SeedAppOptions {
  dataDir: string;
  /** Layered over NODE_ENV=test and SEED_ON_START=true. */
  env?: Record<string, string>;
  /** Seed from this snapshot instead of seed/movies.json. */
  snapshot?: SeedSnapshot;
}

export interface SeedApp {
  app: INestApplication;
  db: AppDatabase;
  /** Everything the app logged, start-up included. */
  logs: LogEntry[];
  /** Closes the app; the data directory is kept. */
  close(): Promise<void>;
}

export async function startSeedApp(options: SeedAppOptions): Promise<SeedApp> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: options.dataDir,
    RATE_LIMIT_DISABLED: 'true',
    SEED_ON_START: 'true',
    ...options.env,
  });

  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(PASSWORD_HASH_OPTIONS)
    .useValue(TEST_HASH_OPTIONS);
  const { snapshot } = options;
  if (snapshot) {
    builder = builder.overrideProvider(SEED_SNAPSHOT_LOADER).useValue(() => snapshot);
  }
  const moduleRef = await builder.compile();

  const logger = new CapturingLogger();
  const app = moduleRef.createNestApplication({ logger });
  await app.init();
  return {
    app,
    db: app.get(DatabaseService).db,
    logs: logger.entries,
    close: () => app.close(),
  };
}
