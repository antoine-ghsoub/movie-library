import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/create-test-app.js';

describe('health endpoints', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('GET /health reports status, version and git SHA', async () => {
    const response = await request(t.http).get('/health').expect(200);

    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(response.body).toEqual({
      status: 'ok',
      version: expect.any(String),
      gitSha: expect.any(String),
    });
  });

  it('GET /ready answers outside the API prefix', async () => {
    await request(t.http).get('/ready').expect(200, { status: 'ready' });
  });

  it('does not serve the probes under /api/v1', async () => {
    await request(t.http).get('/api/v1/health').expect(404);
  });
});
