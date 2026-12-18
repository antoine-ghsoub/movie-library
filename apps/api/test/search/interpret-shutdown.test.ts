// Graceful shutdown: closing the app aborts the AI call in progress, and the user still gets an
// answer instead of waiting for the endpoint's 60 s timeout.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { startAiStub, type AiStub } from './ai-stub.js';

describe('POST /search/interpret during shutdown', () => {
  let stub: AiStub;
  let t: TestApp;

  beforeAll(async () => {
    stub = await startAiStub();
    stub.reply(() => 'hang');
    t = await createTestApp({ env: { AI_API_URL: stub.url, AI_API_KEY: 'shutdown-test-key' } });
  });

  afterAll(async () => {
    await stub.close();
  });

  it('aborts the call in progress and answers with the fallback', async () => {
    const pending = loginAs(t, 'member')
      .post('/api/v1/search/interpret')
      .send({ query: 'westerns' })
      .then((response) => response);
    await vi.waitFor(() => expect(stub.requests).toHaveLength(1));

    const startedAt = Date.now();
    await t.close();
    const response = await pending;

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      filters: { genre: ['western'] },
      source: 'fallback',
      notice: 'ai_timeout',
    });
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });
});
