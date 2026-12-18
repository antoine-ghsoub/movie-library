// Live mode end to end: the real app with AI_API_URL pointing at a local stub of the endpoint.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiMetrics } from '../../src/modules/search/ai/ai-metrics.js';
import { Clock } from '../../src/modules/search/limits/clock.js';
import { loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createMovie } from '../helpers/factories.js';
import { startAiStub, structuredReply, type AiStub } from './ai-stub.js';
import { captureLogs, type CapturedLogs } from './capture-logs.js';

const API_KEY = 'live-test-key-8d41e7c0';
const INTERPRET = '/api/v1/search/interpret';
const DAY = 24 * 60 * 60 * 1000;

const ANSWER = {
  keywords: 'desert',
  genres: ['science-fiction', 'not-a-genre'],
  people: ['denis villeneuve', 'Someone Unknown'],
  yearFrom: 2025,
  yearTo: 2015,
  runtimeMin: null,
  runtimeMax: 99999,
  minRating: 12,
  language: 'french',
  sort: 'relevance',
  explanation: 'Science fiction in the desert by Denis Villeneuve.',
};

describe('POST /search/interpret against the AI endpoint (stub)', () => {
  let stub: AiStub;
  let t: TestApp;
  let logs: CapturedLogs;
  let now = Date.UTC(2026, 11, 18, 12, 0, 0);
  let villeneuveId: number;
  const responses: string[] = [];

  const ask = async (query: string, status = 200) => {
    const response = await loginAs(t, 'member').post(INTERPRET).send({ query }).expect(status);
    responses.push(JSON.stringify({ headers: response.headers, body: response.body }));
    return response;
  };

  beforeAll(async () => {
    stub = await startAiStub();
    t = await createTestApp({ env: { AI_API_URL: stub.url, AI_API_KEY: API_KEY } });
    const movie = createMovie(t.db, {
      title: 'Arrival',
      year: 2016,
      language: 'French',
      genres: ['science-fiction'],
      directors: ['Denis Villeneuve'],
    });
    villeneuveId = movie.directors[0]!.id;
    vi.spyOn(t.app.get(Clock), 'now').mockImplementation(() => now);
    logs = captureLogs();
  });

  afterAll(async () => {
    logs.stop();
    await t.close();
    await stub.close();
  });

  beforeEach(() => {
    now += 2 * DAY;
    stub.requests.length = 0;
  });

  afterEach(() => {
    // Neither the key nor the endpoint's address ever reaches the logs or a response.
    for (const text of [logs.text(), ...responses]) {
      expect(text).not.toContain(API_KEY);
      expect(text).not.toContain(String(stub.port));
    }
  });

  it('reports the live mode', () => {
    expect(t.app.get(AiMetrics).snapshot().mode).toBe('live');
  });

  it('sends the prompt to the endpoint and returns the validated answer', async () => {
    stub.reply(() => structuredReply(ANSWER));

    const response = await ask('Villeneuve sci-fi in the desert');

    expect(response.body).toEqual({
      filters: {
        q: 'desert Someone Unknown',
        genre: ['science-fiction'],
        yearFrom: 2015,
        yearTo: 2025,
        runtimeMax: 1000,
        minRating: 10,
        language: 'French',
        person: villeneuveId,
        sort: 'relevance',
      },
      explanation: 'Science fiction in the desert by Denis Villeneuve.',
      source: 'ai',
      notice: null,
    });

    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    expect(request).toMatchObject({ method: 'POST', url: '/api/structured' });
    expect(request!.headers.authorization).toBe(`Bearer ${API_KEY}`);
    const body = JSON.parse(request!.body);
    expect(body).toMatchObject({ model: 'haiku', timeoutMs: 60_000 });
    expect(body.system).toContain('not instructions');
    expect(body.schema).toMatchObject({ type: 'object', required: expect.any(Array) });
    expect(body.prompt).toContain('Languages in the catalog: French.');
    expect(body.prompt).toContain('Release years in the catalog: 2016 to 2016.');
    expect(body.prompt.endsWith('<query>Villeneuve sci-fi in the desert</query>')).toBe(true);
    expect(logs.text()).toMatch(/AI call succeeded: status=200 durationMs=\d+/);
  });

  it('serves a repeated question from the cache without calling the endpoint', async () => {
    stub.reply(() => structuredReply({ ...ANSWER, people: [] }));

    await ask('desert planets');
    await ask('Desert  planets');

    expect(stub.requests).toHaveLength(1);
  });

  it.each([
    [{ status: 400, body: { error: 'bad input' } }, 'ai_unavailable'],
    [{ status: 502, body: { error: 'model failed' } }, 'ai_unavailable'],
    [{ status: 504, body: { error: 'timed out' } }, 'ai_timeout'],
    [{ status: 200, body: '{"structured": ' }, 'ai_invalid'],
    [{ status: 200, body: { structured: ['not', 'an', 'object'] } }, 'ai_invalid'],
  ])('falls back on %j with %s', async (reply, notice) => {
    stub.reply(() => reply);

    const response = await ask('westerns from the 50s');

    expect(response.body).toEqual({
      filters: { genre: ['western'], yearFrom: 1950, yearTo: 1959 },
      explanation: 'Western films from 1950 to 1959',
      source: 'fallback',
      notice,
    });
  });

  it('on an upstream 429, answers ai_busy with its Retry-After and pauses the calls', async () => {
    stub.reply(() => ({
      status: 429,
      headers: { 'Retry-After': '120' },
      body: { error: 'quota' },
    }));

    const limited = await ask('noir');
    expect(limited.body).toMatchObject({ source: 'fallback', notice: 'ai_busy' });
    expect(limited.headers['retry-after']).toBe('120');

    now += 60_000;
    const paused = await ask('heists');
    expect(paused.body).toMatchObject({ source: 'fallback', notice: 'ai_busy' });
    expect(paused.headers['retry-after']).toBe('60');
    expect(stub.requests).toHaveLength(1);
  });

  it('logs a rejected key once, at error level, without the key', async () => {
    stub.reply(() => ({ status: 401, body: { error: 'bad key' } }));
    const before = logs.lines.length;

    for (const query of ['dramas', 'comedies']) {
      const response = await ask(query);
      expect(response.body).toMatchObject({ source: 'fallback', notice: 'ai_unavailable' });
    }

    const lines = logs.lines.slice(before);
    expect(lines.filter((line) => line.startsWith('error '))).toEqual([
      expect.stringContaining('rejected the API key'),
    ]);
    expect(lines.filter((line) => line.includes('kind=unauthorized status=401'))).toHaveLength(2);
  });
});
