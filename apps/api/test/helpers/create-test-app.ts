import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication, ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import {
  PASSWORD_HASH_OPTIONS,
  type PasswordHashOptions,
} from '../../src/common/auth/password.service.js';
import { APP_CONFIG, loadConfig, type AppConfig } from '../../src/config/app-config.js';
import type { AppDatabase } from '../../src/db/connection.js';
import { DatabaseService } from '../../src/db/database.service.js';

/**
 * Cheap argon2 parameters for tests only: production hashing costs ~50 ms and 19 MiB per call.
 * Hashes record their own parameters, so verify() works with either preset.
 */
export const TEST_HASH_OPTIONS: PasswordHashOptions = {
  memoryCost: 1024,
  timeCost: 1,
  parallelism: 1,
};

export interface TestAppOptions {
  /** Extra environment variables, for example `{ RATE_LIMIT_DISABLED: 'false' }`. */
  env?: Record<string, string>;
  /** Extra modules to load next to AppModule, for example one with a test-only controller. */
  imports?: ModuleMetadata['imports'];
}

export interface TestApp {
  app: INestApplication;
  /** Pass to supertest: `request(t.http)`. */
  http: Server;
  /** Drizzle database of this app, for factories and assertions. */
  db: AppDatabase;
  config: AppConfig;
  /** Closes the app (and the database), then deletes its temporary data directory. */
  close(): Promise<void>;
}

/**
 * Boots the real AppModule with the production HTTP setup, without listening on a port.
 *
 * Each call gets its own temporary DATA_DIR with a real SQLite file, so WAL, migrations, triggers
 * and FTS5 behave exactly as in production, and test files never share data. The rate limiter and
 * the start-up seed are off unless `env` turns them on, and passwords use the cheap
 * TEST_HASH_OPTIONS.
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const dataDir = mkdtempSync(join(tmpdir(), 'movielib-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: dataDir,
    RATE_LIMIT_DISABLED: 'true',
    SEED_ON_START: 'false',
    ...options.env,
  });

  try {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ...(options.imports ?? [])],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(PASSWORD_HASH_OPTIONS)
      .useValue(TEST_HASH_OPTIONS)
      .compile();

    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();

    return {
      app,
      http: app.getHttpServer() as Server,
      db: app.get(DatabaseService).db,
      config,
      async close() {
        await app.close();
        rmSync(dataDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    rmSync(dataDir, { recursive: true, force: true });
    throw error;
  }
}
