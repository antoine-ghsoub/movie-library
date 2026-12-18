export interface WindowLimit {
  /** Events allowed in any window of `windowMs`. */
  limit: number;
  windowMs: number;
}

/** Above this many keys, `record` also drops keys whose events have all expired. */
const SWEEP_THRESHOLD = 1000;

/**
 * Rate limiter that remembers when each counted event happened (a sliding-window log), per key.
 * Unlike fixed windows it never lets a burst straddle a window boundary, so "6 a minute" holds
 * for every 60 seconds, which keeps us under the AI key's own per-minute limit.
 *
 * In memory, single process. The caller passes `now` (unix ms) to every method, so tests need
 * no fake timers.
 */
export class SlidingWindowLimiter {
  private readonly events = new Map<string, number[]>();
  private readonly longestWindowMs: number;

  constructor(private readonly limits: readonly WindowLimit[]) {
    this.longestWindowMs = Math.max(...limits.map((limit) => limit.windowMs));
  }

  /** Milliseconds until `key` may have one more event; 0 when it may have one now. */
  waitTime(key: string, now: number): number {
    const events = this.recentEvents(key, now);
    let wait = 0;
    for (const { limit, windowMs } of this.limits) {
      const inWindow = events.filter((at) => at > now - windowMs);
      if (inWindow.length >= limit) {
        // Events are in time order: once this one leaves the window, one more fits.
        const blocking = inWindow[inWindow.length - limit]!;
        wait = Math.max(wait, blocking + windowMs - now);
      }
    }
    return wait;
  }

  /** Counts one event for `key` at `now`. Call `waitTime` first: this does not check limits. */
  record(key: string, now: number): void {
    const events = this.recentEvents(key, now);
    events.push(now);
    this.events.set(key, events);
    if (this.events.size > SWEEP_THRESHOLD) {
      this.sweep(now);
    }
  }

  /** Takes back an event recorded at `at`, for a call that ended up not counting. */
  refund(key: string, at: number): void {
    const events = this.events.get(key);
    const index = events?.lastIndexOf(at) ?? -1;
    if (events && index >= 0) {
      events.splice(index, 1);
    }
  }

  /** Number of keys currently remembered (for tests). */
  get size(): number {
    return this.events.size;
  }

  /** The key's events still inside the longest window, oldest first. Forgets the rest. */
  private recentEvents(key: string, now: number): number[] {
    const events = (this.events.get(key) ?? []).filter((at) => at > now - this.longestWindowMs);
    if (events.length === 0) {
      this.events.delete(key);
    } else {
      this.events.set(key, events);
    }
    return events;
  }

  private sweep(now: number): void {
    for (const key of [...this.events.keys()]) {
      this.recentEvents(key, now);
    }
  }
}
