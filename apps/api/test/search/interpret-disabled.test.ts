// Production without AI_API_URL: no AI client at all; every answer is the rule-based fallback.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiMetrics } from '../../src/modules/search/ai/ai-metrics.js';
import { loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

describe('POST /search/interpret in production without AI configuration', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { NODE_ENV: 'production' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('answers with the rule-based interpretation and the ai_disabled notice', async () => {
    const response = await loginAs(t, 'member')
      .post('/api/v1/search/interpret')
      .send({ query: '90s sci-fi under two hours' })
      .expect(200);

    expect(response.body).toEqual({
      filters: { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
      explanation: 'Science Fiction films from 1990 to 1999 under 120 minutes',
      source: 'fallback',
      notice: 'ai_disabled',
    });
  });

  it('never applies the AI quotas, since nothing is called', async () => {
    const member = loginAs(t, 'member');
    for (let i = 0; i < 5; i++) {
      await member
        .post('/api/v1/search/interpret')
        .send({ query: `westerns ${i}` })
        .expect(200);
    }
  });

  it('reports the disabled mode and no calls in the metrics', () => {
    expect(t.app.get(AiMetrics).snapshot()).toMatchObject({
      mode: 'disabled',
      calls: 0,
      successes: 0,
      fallbacks: 6,
      lastCallAt: null,
      lastDurationMs: null,
    });
  });
});
