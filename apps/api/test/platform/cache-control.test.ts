// Cache-Control: every API answer is no-store; the SPA's files and the docs keep their own policy.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

describe('Cache-Control', () => {
  let t: TestApp;
  let fixtureDir: string;

  beforeAll(async () => {
    fixtureDir = mkdtempSync(join(tmpdir(), 'movielib-web-'));
    const webDist = join(fixtureDir, 'web');
    mkdirSync(join(webDist, 'assets'), { recursive: true });
    writeFileSync(join(webDist, 'index.html'), '<!doctype html><title>Fixture</title>');
    writeFileSync(join(webDist, 'assets', 'app-abc123.js'), 'export {};');
    t = await createTestApp({ env: { WEB_DIST: webDist } });
  });

  afterAll(async () => {
    await t.close();
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('is no-store on a signed-in API answer', async () => {
    const response = await loginAs(t, 'member').get('/api/v1/auth/me').expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('is no-store on the admin export', async () => {
    const response = await loginAs(t, 'admin').get('/api/v1/admin/export').expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('is no-store on error answers too', async () => {
    const unauthorized = await anonymous(t).get('/api/v1/me/watchlist').expect(401);
    const notFound = await anonymous(t).get('/api/v1/nope').expect(404);

    for (const response of [unauthorized, notFound]) {
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });

  it('leaves the hashed static assets cacheable', async () => {
    const response = await request(t.http).get('/assets/app-abc123.js').expect(200);

    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('leaves the docs and the probes alone', async () => {
    const docs = await request(t.http).get('/docs').expect(200);
    const health = await request(t.http).get('/health').expect(200);

    expect(docs.headers['cache-control']).not.toBe('no-store');
    expect(health.headers['cache-control']).not.toBe('no-store');
  });
});
