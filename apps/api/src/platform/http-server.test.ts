import { describe, expect, it } from 'vitest';
import { REQUEST_TIMEOUT_MS } from '../modules/search/ai/http-ai-client.js';
import { QUEUE_OPTIONS } from '../modules/search/search.service.js';
import { SERVER_TIMEOUTS } from './http-server.js';

describe('SERVER_TIMEOUTS and the slowest handler', () => {
  // The slowest answer is an AI search that waits its full time in line, then hits our own limit.
  const aiSearchWorstCaseMs = QUEUE_OPTIONS.maxWaitMs + REQUEST_TIMEOUT_MS;

  it('lets the AI search take longer than the time allowed to receive a request', () => {
    expect(aiSearchWorstCaseMs).toBeGreaterThan(SERVER_TIMEOUTS.requestTimeout);
  });

  it('has no socket inactivity timeout that would cut the AI search short', () => {
    const inactivityLimit = SERVER_TIMEOUTS.timeout;
    expect(inactivityLimit === 0 || inactivityLimit > aiSearchWorstCaseMs).toBe(true);
  });
});
