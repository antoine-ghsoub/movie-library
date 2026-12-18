// Graceful shutdown: closing the app aborts the AI call in progress and turns waiting queries
// away; every user still gets an answer instead of waiting for the endpoint's 60 s timeout. The
// notice is ai_unavailable, not ai_timeout: the endpoint was not too slow, the server stopped.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AiMetrics } from '../../src/modules/search/ai/ai-metrics.js';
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

  it('answers the call in progress and the one waiting with the fallback and ai_unavailable', async () => {
    const send = (query: string) =>
      loginAs(t, 'member')
        .post('/api/v1/search/interpret')
        .send({ query })
        .then((response) => response);
    const running = send('westerns');
    await vi.waitFor(() => expect(stub.requests).toHaveLength(1));
    // Another member with another query: it waits in the queue for the only AI slot.
    const waiting = send('comedies');
    await vi.waitFor(() => expect(t.app.get(AiMetrics).queued()).toBe(1));

    const startedAt = Date.now();
    await t.close();
    const responses = await Promise.all([running, waiting]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(responses[0]!.body).toMatchObject({
      filters: { genre: ['western'] },
      source: 'fallback',
      notice: 'ai_unavailable',
    });
    expect(responses[1]!.body).toMatchObject({
      filters: { genre: ['comedy'] },
      source: 'fallback',
      notice: 'ai_unavailable',
    });
    expect(stub.requests).toHaveLength(1);
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });
});
