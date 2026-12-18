// The OpenAPI generator builds the app without initialising it, on machines (CI) that have no
// data directory: the database must not be touched until init.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { APP_CONFIG, loadConfig } from '../src/config/app-config.js';
import { DATABASE_FILE, DatabaseService } from '../src/db/database.service.js';

describe('database lifecycle', () => {
  let root: string;
  let dataDir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'movielib-lifecycle-'));
    dataDir = join(root, 'data'); // does not exist yet
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  async function buildApp() {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(loadConfig({ DATA_DIR: dataDir }))
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    return app;
  }

  it('creates nothing until the app is initialised, then opens and migrates on init', async () => {
    const app = await buildApp();
    expect(existsSync(dataDir)).toBe(false);

    await app.init();
    expect(existsSync(join(dataDir, DATABASE_FILE))).toBe(true);
    const tables = app
      .get(DatabaseService)
      .sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'movies_fts'")
      .all();
    expect(tables).toHaveLength(1);

    await app.close();
  });

  it('closes cleanly without ever opening the database', async () => {
    const app = await buildApp();

    await expect(app.close()).resolves.toBeUndefined();
    expect(existsSync(dataDir)).toBe(false);
  });

  it('starts twice on the same data directory (migrations are applied once)', async () => {
    const first = await buildApp();
    await first.init();
    await first.close();

    const second = await buildApp();
    await second.init();
    const genreCount = second
      .get(DatabaseService)
      .sqlite.prepare('SELECT count(*) AS n FROM genres')
      .get();
    expect(genreCount).toEqual({ n: 18 });
    await second.close();
  });
});
