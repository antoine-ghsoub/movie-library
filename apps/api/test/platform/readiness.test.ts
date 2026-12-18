import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_VERSION_KEY } from '../../src/common/domain.js';
import { APP_CONFIG, loadConfig } from '../../src/config/app-config.js';
import { ConfigModule } from '../../src/config/config.module.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { DbModule } from '../../src/db/db.module.js';
import { appMeta } from '../../src/db/schema.js';
import { HealthModule } from '../../src/modules/health/health.module.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

interface ProbeApp {
  app: INestApplication;
  http: Server;
  database: DatabaseService;
  close(): Promise<void>;
}

/**
 * Only the health module, on its own temporary database. With the full AppModule,
 * SEED_ON_START=true would run the seeder; here nothing seeds, so the test decides when the seed
 * marker appears.
 */
async function createProbeApp(env: Record<string, string>): Promise<ProbeApp> {
  const dataDir = mkdtempSync(join(tmpdir(), 'movielib-test-'));
  const config = loadConfig({ NODE_ENV: 'test', DATA_DIR: dataDir, ...env });
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule, DbModule, HealthModule],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return {
    app,
    http: app.getHttpServer() as Server,
    database: app.get(DatabaseService),
    async close() {
      await app.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

describe('GET /ready while the seed is pending (SEED_ON_START=true)', () => {
  let probe: ProbeApp;

  beforeAll(async () => {
    probe = await createProbeApp({
      SEED_ON_START: 'true',
      APP_VERSION: '1.2.3',
      GIT_SHA: 'abc1234',
    });
  });

  afterAll(async () => {
    await probe.close();
  });

  it('answers 503 "starting" until the seed marker exists, then 200 "ready"', async () => {
    const starting = await request(probe.http).get('/ready').expect(503);
    expect(starting.headers['content-type']).toMatch(/^application\/json/);
    expect(starting.body).toEqual({
      status: 'starting',
      db: 'ok',
      seeded: false,
      ai: 'fake',
      version: '1.2.3',
      gitSha: 'abc1234',
    });

    probe.database.db.insert(appMeta).values({ key: SEED_VERSION_KEY, value: 'test' }).run();

    const ready = await request(probe.http).get('/ready').expect(200);
    expect(ready.body).toEqual({
      status: 'ready',
      db: 'ok',
      seeded: true,
      ai: 'fake',
      version: '1.2.3',
      gitSha: 'abc1234',
    });
  });

  it('answers 503 with db "error" when the database cannot be read', async () => {
    probe.database.sqlite.exec('DROP TABLE app_meta');

    const response = await request(probe.http).get('/ready').expect(503);

    expect(response.body).toMatchObject({ status: 'starting', db: 'error', seeded: false });
  });

  it('keeps /health a pure liveness probe', async () => {
    const response = await request(probe.http).get('/health').expect(200);

    expect(response.body).toMatchObject({ status: 'ok', version: '1.2.3', gitSha: 'abc1234' });
  });
});

describe('GET /ready reports the AI mode', () => {
  it.each([
    [{ NODE_ENV: 'test' }, 'fake'],
    [{ NODE_ENV: 'development' }, 'fake'],
    [{ NODE_ENV: 'production' }, 'disabled'],
    [{ NODE_ENV: 'production', AI_API_URL: 'http://ai.test:8080', AI_API_KEY: 'key' }, 'live'],
  ])('%o gives ai "%s"', async (env, ai) => {
    const probe = await createProbeApp({ SEED_ON_START: 'false', ...env });
    try {
      const response = await request(probe.http).get('/ready').expect(200);
      expect(response.body.ai).toBe(ai);
    } finally {
      await probe.close();
    }
  });
});

describe('probes on the full app (seeding off, as in the tests)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { BUILD_TIME: '2026-12-18T12:00:00Z' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('GET /ready is ready without a seed when seeding is switched off', async () => {
    const response = await request(t.http).get('/ready').expect(200);

    expect(response.body).toEqual({
      status: 'ready',
      db: 'ok',
      seeded: false,
      ai: 'fake',
      version: t.config.version,
      gitSha: t.config.gitSha,
    });
  });

  it('GET /health reports the build time and the uptime', async () => {
    const response = await request(t.http).get('/health').expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      version: t.config.version,
      gitSha: t.config.gitSha,
      builtAt: '2026-12-18T12:00:00Z',
      uptimeS: expect.any(Number),
    });
    expect(Number.isInteger(response.body.uptimeS)).toBe(true);
  });

  it('is never rate limited', async () => {
    const limited = await createTestApp({ env: { RATE_LIMIT_DISABLED: 'false' } });
    try {
      // More than the default limit of 120 requests per minute.
      for (let i = 0; i < 125; i++) {
        await request(limited.http).get('/ready').expect(200);
      }
    } finally {
      await limited.close();
    }
  });
});
