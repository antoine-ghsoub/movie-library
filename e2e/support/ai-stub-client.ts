import { expect, type APIRequestContext } from '@playwright/test';
import { aiStubURL } from './env';

/** Answers the stub can give to the next AI call (see ai-stub.mjs). */
export type StubMode = 'normal' | 'slow' | 'rate_limited' | 'unavailable' | 'timeout' | 'malformed';

export interface StubAnswer {
  mode: StubMode;
  delayMs?: number;
  /** Retry-After seconds sent with `rate_limited`. */
  retryAfter?: number;
  /** Properties forced into the `structured` answer (normal and slow). */
  structured?: Record<string, unknown>;
}

export interface StubState {
  calls: number;
  callsLastMinute: number;
  /** Unix ms until which our last 429 told the API to back off. */
  pausedUntil: number;
  next: StubMode;
  last: {
    at: string;
    authorized: boolean;
    status?: number;
    mode?: StubMode;
    model?: string | null;
    timeoutMs?: number | null;
    hasSystem?: boolean;
    schemaProperties?: string[];
  } | null;
}

/**
 * The API's own AI quota: 6 calls a minute for the whole server (search.service.ts). Specs that
 * make real calls wait for room first, so a re-run or a retry never runs into it by accident.
 */
const SERVER_CALLS_PER_MINUTE = 6;

/** Control client of the AI stub. Only one spec file steers it, so its tests run in order. */
export class AiStub {
  constructor(private readonly request: APIRequestContext) {}

  /** Sets the answer to the next AI call only; later calls are normal again. */
  async nextAnswer(answer: StubAnswer): Promise<void> {
    const response = await this.request.post(`${aiStubURL}/__control`, { data: answer });
    expect(response.status()).toBe(200);
  }

  async state(): Promise<StubState> {
    const response = await this.request.get(`${aiStubURL}/__control`);
    expect(response.status()).toBe(200);
    return (await response.json()) as StubState;
  }

  /**
   * Waits until the API may make `calls` more AI calls: no back-off from an earlier 429 is still
   * running and the server-wide quota of the last minute has room.
   */
  async waitForRoom(calls: number): Promise<void> {
    await expect
      .poll(
        async () => {
          const state = await this.state();
          const paused = state.pausedUntil > Date.now();
          return !paused && state.callsLastMinute + calls <= SERVER_CALLS_PER_MINUTE;
        },
        { message: 'room in the AI quota', timeout: 75_000, intervals: [1_000] },
      )
      .toBe(true);
  }
}
