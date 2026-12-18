import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionService } from '../../common/auth/session.service.js';
import { SESSION_CLEANUP_INTERVAL_MS, SessionCleanupService } from './session-cleanup.service.js';

// The schedule is the unit under test, so this file fakes the clock; the database side of the
// cleanup is covered by test/auth/session-cleanup.test.ts.
describe('SessionCleanupService', () => {
  const deleteExpired = vi.fn<() => number>();
  let service: SessionCleanupService;

  beforeEach(() => {
    vi.useFakeTimers();
    deleteExpired.mockReset().mockReturnValue(0);
    service = new SessionCleanupService({ deleteExpired } as unknown as SessionService);
  });

  afterEach(() => {
    service.onModuleDestroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('runs at bootstrap, then every hour', () => {
    service.onApplicationBootstrap();
    expect(deleteExpired).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(SESSION_CLEANUP_INTERVAL_MS - 1);
    expect(deleteExpired).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(deleteExpired).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(SESSION_CLEANUP_INTERVAL_MS);
    expect(deleteExpired).toHaveBeenCalledTimes(3);
  });

  it('stops when the module is destroyed', () => {
    service.onApplicationBootstrap();

    service.onModuleDestroy();
    vi.advanceTimersByTime(3 * SESSION_CLEANUP_INTERVAL_MS);

    expect(deleteExpired).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('logs a failed run and tries again at the next tick', () => {
    const logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    deleteExpired.mockImplementationOnce(() => {
      throw new Error('database is locked');
    });

    expect(() => service.onApplicationBootstrap()).not.toThrow();
    expect(logError).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(SESSION_CLEANUP_INTERVAL_MS);
    expect(deleteExpired).toHaveBeenCalledTimes(2);
  });

  it('can be destroyed without having started (the OpenAPI script never bootstraps)', () => {
    expect(() => service.onModuleDestroy()).not.toThrow();
  });
});
