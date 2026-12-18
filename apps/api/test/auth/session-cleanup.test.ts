import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_TTL_MS } from '../../src/common/auth/session.service.js';
import { closeDatabase, openDatabase } from '../../src/db/connection.js';
import { DATABASE_FILE } from '../../src/db/database.service.js';
import { sessions, users } from '../../src/db/schema.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

describe('expired-session cleanup at start-up', () => {
  // The app is started on a database that already holds sessions, as after a restart.
  const dataDir = mkdtempSync(join(tmpdir(), 'movielib-cleanup-'));
  let t: TestApp;

  beforeAll(async () => {
    const { sqlite, db } = openDatabase(join(dataDir, DATABASE_FILE));
    const user = db
      .insert(users)
      .values({ email: 'sleeper@test.local', displayName: 'Sleeper', passwordHash: 'x' })
      .returning()
      .get();
    const now = Date.now();
    db.insert(sessions)
      .values([
        { tokenHash: 'expired', userId: user.id, expiresAt: new Date(now - 1000) },
        { tokenHash: 'valid', userId: user.id, expiresAt: new Date(now + SESSION_TTL_MS) },
      ])
      .run();
    closeDatabase(sqlite);

    t = await createTestApp({ env: { DATA_DIR: dataDir } });
  });

  afterAll(async () => {
    await t?.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('deletes expired sessions when the application starts, and keeps valid ones', () => {
    const remaining = t.db.select({ tokenHash: sessions.tokenHash }).from(sessions).all();

    expect(remaining).toEqual([{ tokenHash: 'valid' }]);
  });
});
