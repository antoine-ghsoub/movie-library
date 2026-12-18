// POST /search/interpret through the real app. Without AI_API_URL and outside production the
// FakeAiClient answers, so the whole path (quotas, queue, cache, output check) runs as live.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiMetrics } from '../../src/modules/search/ai/ai-metrics.js';
import { Clock } from '../../src/modules/search/limits/clock.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie } from '../helpers/factories.js';

const INTERPRET = '/api/v1/search/interpret';
const DAY = 24 * 60 * 60 * 1000;

const ask = (agent: Agent, query: string) => agent.post(INTERPRET).send({ query });

describe('POST /search/interpret (fake AI)', () => {
  let t: TestApp;
  let now = Date.UTC(2026, 11, 18, 12, 0, 0);
  let metrics: AiMetrics;

  beforeAll(async () => {
    t = await createTestApp();
    createMovie(t.db, { title: 'Amélie', language: 'French', year: 2001 });
    // Quotas and the cache read the injected clock; each test moves it on by two days, so it
    // starts with fresh minute and day quotas and an expired cache.
    vi.spyOn(t.app.get(Clock), 'now').mockImplementation(() => now);
    metrics = t.app.get(AiMetrics);
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(() => {
    now += 2 * DAY;
  });

  it('answers with the AI interpretation', async () => {
    const response = await ask(loginAs(t, 'member'), '90s sci-fi under two hours').expect(200);

    expect(response.body).toEqual({
      filters: { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
      explanation: 'Science Fiction films from 1990 to 1999 under 120 minutes',
      source: 'ai',
      notice: null,
    });
    expect(response.headers['retry-after']).toBeUndefined();
  });

  it('knows the languages of the catalog', async () => {
    const response = await ask(loginAs(t, 'member'), 'french comedies').expect(200);

    expect(response.body.filters).toEqual({ genre: ['comedy'], language: 'French' });
  });

  it('reports the fake mode in the metrics', () => {
    expect(metrics.snapshot()).toMatchObject({ mode: 'fake' });
  });

  describe('when the AI fails, still answers 200 with the rule-based interpretation', () => {
    it.each([
      ['#timeout', 'ai_timeout'],
      ['#unavailable', 'ai_unavailable'],
      ['#invalid', 'ai_invalid'],
      ['#busy', 'ai_busy'],
    ])('%s -> %s', async (token, notice) => {
      const before = metrics.snapshot();

      const response = await ask(loginAs(t, 'member'), `90s sci-fi ${token}`).expect(200);

      expect(response.body).toEqual({
        filters: { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999 },
        explanation: 'Science Fiction films from 1990 to 1999',
        source: 'fallback',
        notice,
      });
      const after = metrics.snapshot();
      expect(after.calls).toBe(before.calls + 1);
      expect(after.fallbacks).toBe(before.fallbacks + 1);
    });

    it('sends Retry-After with ai_busy, and stops calling the AI until then', async () => {
      const member = loginAs(t, 'member');
      const busy = await ask(member, 'westerns #busy').expect(200);
      expect(busy.headers['retry-after']).toBe('30');

      const callsBefore = metrics.snapshot().calls;
      now += 10_000;
      const paused = await ask(member, 'war films').expect(200);

      expect(paused.body).toMatchObject({ source: 'fallback', notice: 'ai_busy' });
      expect(paused.headers['retry-after']).toBe('20');
      expect(metrics.snapshot().calls).toBe(callsBefore);

      now += 20_000;
      const resumed = await ask(member, 'war films').expect(200);
      expect(resumed.body.source).toBe('ai');
    });

    it('does not count fallbacks against the user quota', async () => {
      const member = loginAs(t, 'member');
      for (const token of ['#timeout', '#unavailable', '#invalid']) {
        await ask(member, `dramas ${token}`).expect(200);
      }

      for (const query of ['dramas', 'comedies', 'westerns']) {
        const response = await ask(member, query).expect(200);
        expect(response.body.source).toBe('ai');
      }
    });
  });

  describe('quotas', () => {
    it('answers 429 with Retry-After once a user has asked 3 times in a minute', async () => {
      const member = loginAs(t, 'member');
      for (const query of ['dramas', 'comedies', 'westerns']) {
        await ask(member, query).expect(200);
      }

      now += 15_000;
      const response = await ask(member, 'thrillers').expect(429);

      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.headers['retry-after']).toBe('45');
      expect(response.body).toMatchObject({ status: 429, title: 'Too Many Requests' });
      expect(response.body.detail).toMatch(/3 questions a minute/);
      // Other users are not affected.
      await ask(loginAs(t, 'member'), 'thrillers').expect(200);
    });

    it('still serves a cached answer to a user over their quota', async () => {
      const member = loginAs(t, 'member');
      for (const query of ['horror', 'musicals', 'mysteries']) {
        await ask(member, query).expect(200);
      }
      await ask(member, 'anime').expect(429);

      const cached = await ask(member, 'Horror').expect(200);
      expect(cached.body.source).toBe('ai');
    });

    it('lets the user ask again once the minute has passed', async () => {
      const member = loginAs(t, 'member');
      for (const query of ['noir', 'docs', 'rom-coms']) {
        await ask(member, query).expect(200);
      }
      await ask(member, 'kids films').expect(429);

      now += 60_000;
      await ask(member, 'kids films').expect(200);
    });

    it('limits a user to 20 a day', async () => {
      const member = loginAs(t, 'member');
      for (let i = 0; i < 20; i++) {
        // Three a minute stays within the minute quota; the day quota still adds up.
        now += 21_000;
        await ask(member, `films from ${1950 + i}`).expect(200);
      }

      now += 60_000;
      const response = await ask(member, 'films from 1999').expect(429);
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(20 * 60 * 60);
    });

    it('answers ai_busy, not 429, once the server-wide quota of 6 a minute is spent', async () => {
      for (const [index, agent] of [loginAs(t, 'member'), loginAs(t, 'member')].entries()) {
        for (const genre of ['dramas', 'comedies', 'westerns']) {
          await ask(agent, `${genre} ${index}`).expect(200);
        }
      }
      const callsBefore = metrics.snapshot().calls;

      const response = await ask(loginAs(t, 'member'), 'war films from the 60s').expect(200);

      expect(response.body).toEqual({
        filters: { genre: ['war'], yearFrom: 1960, yearTo: 1969 },
        explanation: 'War films from 1960 to 1969',
        source: 'fallback',
        notice: 'ai_busy',
      });
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
      expect(metrics.snapshot().calls).toBe(callsBefore);
    });
  });

  describe('cache', () => {
    it('answers the same question (any case or spacing) without calling the AI again', async () => {
      const before = metrics.snapshot();

      const first = await ask(loginAs(t, 'member'), 'Highly rated westerns').expect(200);
      const second = await ask(loginAs(t, 'member'), '  highly   RATED westerns ').expect(200);

      expect(second.body).toEqual(first.body);
      const after = metrics.snapshot();
      expect(after.calls).toBe(before.calls + 1);
      expect(after.cacheHits).toBe(before.cacheHits + 1);
    });

    it('does not cache fallbacks', async () => {
      const member = loginAs(t, 'member');
      await ask(member, 'space operas #timeout').expect(200);
      const before = metrics.snapshot();

      await ask(member, 'space operas #timeout').expect(200);

      expect(metrics.snapshot().calls).toBe(before.calls + 1);
    });
  });

  describe('validation and access', () => {
    it('requires a signed-in user', async () => {
      const response = await ask(anonymous(t), '90s sci-fi').expect(401);

      expect(response.body).toMatchObject({ status: 401 });
    });

    it.each([
      ['an empty query', { query: '' }],
      ['a blank query', { query: '   ' }],
      ['a query over 300 characters', { query: 'a'.repeat(301) }],
      ['no query', {}],
      ['a query that is not a string', { query: 42 }],
      ['an unknown property', { query: 'sci-fi', model: 'opus' }],
    ])('rejects %s with 400', async (_label, body) => {
      const response = await loginAs(t, 'member').post(INTERPRET).send(body).expect(400);

      expect(response.body).toMatchObject({ status: 400, errors: expect.any(Array) });
    });

    it('accepts a query of exactly 300 characters', async () => {
      await ask(loginAs(t, 'member'), 'a'.repeat(300)).expect(200);
    });
  });
});
