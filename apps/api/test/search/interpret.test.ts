// POST /search/interpret through the real app. Without AI_API_URL and outside production the
// FakeAiClient answers, so the whole path (quotas, queue, cache, output check) runs as live.
// TRUST_PROXY lets a test pick the client address with X-Forwarded-For; without the header every
// request comes from the loopback address.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiMetrics } from '../../src/modules/search/ai/ai-metrics.js';
import { Clock } from '../../src/modules/search/limits/clock.js';
import { anonymous, loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie, createUser } from '../helpers/factories.js';

const INTERPRET = '/api/v1/search/interpret';
const DAY = 24 * 60 * 60 * 1000;

const ask = (agent: Agent, query: string) => agent.post(INTERPRET).send({ query });
/** The agent's requests come from `ip`. */
const from = (agent: Agent, ip: string) => agent.set('X-Forwarded-For', ip);

describe('POST /search/interpret (fake AI)', () => {
  let t: TestApp;
  let now = Date.UTC(2026, 11, 18, 12, 0, 0);
  let metrics: AiMetrics;

  beforeAll(async () => {
    t = await createTestApp({ env: { TRUST_PROXY: 'true' } });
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
      // Other users elsewhere are not affected (one address shares a budget: see below).
      await ask(from(loginAs(t, 'member'), '198.51.100.1'), 'thrillers').expect(200);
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
      const users = [
        from(loginAs(t, 'member'), '198.51.100.11'),
        from(loginAs(t, 'member'), '198.51.100.12'),
      ];
      for (const [index, agent] of users.entries()) {
        for (const genre of ['dramas', 'comedies', 'westerns']) {
          await ask(agent, `${genre} ${index}`).expect(200);
        }
      }
      const callsBefore = metrics.snapshot().calls;

      const response = await ask(
        from(loginAs(t, 'member'), '198.51.100.13'),
        'war films from the 60s',
      ).expect(200);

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

  describe('quotas per client address', () => {
    it('shares 20 a day between all the accounts on one address', async () => {
      const ip = '203.0.113.50';
      const [first, second] = [from(loginAs(t, 'member'), ip), from(loginAs(t, 'member'), ip)];
      for (let i = 0; i < 20; i++) {
        // Three a minute stays within the minute quotas; the day quota still adds up.
        now += 21_000;
        await ask(i % 2 === 0 ? first : second, `films from ${1900 + i}`).expect(200);
      }

      now += 60_000;
      const refused = await ask(from(loginAs(t, 'member'), ip), 'films from 1999').expect(429);

      expect(refused.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(Number(refused.headers['retry-after'])).toBeGreaterThan(20 * 60 * 60);
      expect(refused.body).toMatchObject({ status: 429, title: 'Too Many Requests' });
      // Each account has used only half of its own quota: elsewhere, it may still ask.
      await ask(from(first, '203.0.113.51'), 'films from 1999').expect(200);
    });

    it('shares the minute quota between the accounts on one address', async () => {
      const ip = '203.0.113.52';
      for (const query of ['dramas', 'comedies', 'westerns']) {
        await ask(from(loginAs(t, 'member'), ip), query).expect(200);
      }

      const refused = await ask(from(loginAs(t, 'member'), ip), 'thrillers').expect(429);
      expect(refused.headers['retry-after']).toBe('60');
    });

    it('groups IPv6 clients by their /64 network', async () => {
      for (const host of ['a', 'b', 'c']) {
        await ask(from(loginAs(t, 'member'), `2001:db8:1:2::${host}`), `${host} dramas`).expect(
          200,
        );
      }

      await ask(from(loginAs(t, 'member'), '2001:db8:1:2::d'), 'd dramas').expect(429);
      await ask(from(loginAs(t, 'member'), '2001:db8:1:3::d'), 'd dramas').expect(200);
    });

    it('still limits a regular account across addresses', async () => {
      const member = loginAs(t, 'member');
      for (const [index, query] of ['dramas', 'comedies', 'westerns'].entries()) {
        await ask(from(member, `198.51.100.${30 + index}`), query).expect(200);
      }

      await ask(from(member, '198.51.100.33'), 'thrillers').expect(429);
    });

    it('gives each address its own quota on a shared demo account', async () => {
      const demo = createUser(t.db, { role: 'member', isDemo: true });
      for (const query of ['dramas', 'comedies', 'westerns']) {
        await ask(from(loginAs(t, demo), '198.51.100.40'), query).expect(200);
      }
      await ask(from(loginAs(t, demo), '198.51.100.40'), 'thrillers').expect(429);

      // Another visitor signed in to the same account, from elsewhere, is not locked out.
      const response = await ask(from(loginAs(t, demo), '198.51.100.41'), 'thrillers').expect(200);
      expect(response.body.source).toBe('ai');
    });

    it('refunds both the account and the address when the AI fails', async () => {
      const member = loginAs(t, 'member');
      for (const token of ['#timeout', '#unavailable', '#invalid']) {
        await ask(from(member, '198.51.100.50'), `dramas ${token}`).expect(200);
      }

      // Neither quota kept the three fallbacks.
      const sameAddress = await ask(from(loginAs(t, 'member'), '198.51.100.50'), 'dramas');
      expect(sameAddress.body.source).toBe('ai');
      const sameAccount = await ask(from(member, '198.51.100.51'), 'comedies');
      expect(sameAccount.body.source).toBe('ai');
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
