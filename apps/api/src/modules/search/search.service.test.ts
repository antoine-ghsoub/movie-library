// The AI waiting line from SearchService's side: a query turned away because the line is full,
// or because it waited too long, still gets an answer, and a hint of when to ask again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config/app-config.js';
import { AiError, type AiClient } from './ai/ai-client.js';
import { AiMetrics } from './ai/ai-metrics.js';
import type { CatalogFacts } from './catalog-facts.js';
import { Clock } from './limits/clock.js';
import type { SearchRepository } from './search.repository.js';
import { SearchService, type InterpretOutcome } from './search.service.js';

/** The service's wait bound for the AI slot (10 s), as a Retry-After. */
const QUEUE_WAIT_SECONDS = 10;

/** An AI endpoint that never answers; closing the service aborts the call in progress. */
const hangingClient: AiClient = {
  structured: (_request, signal) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new AiError('unavailable')));
    }),
};

const catalog = {
  get: () => ({ currentYear: 2026, languages: [], yearRange: null }),
} as unknown as CatalogFacts;
const repository = { findPeopleByName: () => [] } as unknown as SearchRepository;

describe('SearchService when the AI waiting line turns a query away', () => {
  let service: SearchService;

  beforeEach(() => {
    // Only the queue's wait timer is faked; the quotas read the real clock.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    service = new SearchService(
      hangingClient,
      catalog,
      repository,
      new AiMetrics(loadConfig({})),
      new Clock(),
    );
  });

  afterEach(() => {
    service.onModuleDestroy();
    vi.useRealTimers();
  });

  /** One query per user and per address, so that no user or address quota is involved. */
  const ask = (index: number): Promise<InterpretOutcome> =>
    service.interpret(`westerns ${index}`, {
      userId: index,
      isDemo: false,
      addressKey: `192.0.2.${index}`,
    });

  const busyAnswer = {
    kind: 'answer',
    result: expect.objectContaining({ source: 'fallback', notice: 'ai_busy' }),
    retryAfterSeconds: QUEUE_WAIT_SECONDS,
  };

  it('answers ai_busy with a Retry-After when the line is full', async () => {
    const running = ask(1);
    const waiting = [ask(2), ask(3), ask(4)];

    expect(await ask(5)).toEqual(busyAnswer);

    service.onModuleDestroy();
    await Promise.all([running, ...waiting]);
  });

  it('answers ai_busy with a Retry-After when the wait for the slot runs out', async () => {
    const running = ask(1);
    const waiting = ask(2);

    await vi.advanceTimersByTimeAsync(QUEUE_WAIT_SECONDS * 1000);

    expect(await waiting).toEqual(busyAnswer);
    service.onModuleDestroy();
    await running;
  });
});
