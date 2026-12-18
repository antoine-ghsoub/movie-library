import { describe, expect, it } from 'vitest';
import { SlidingWindowLimiter } from './sliding-window.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);

/** Records events for `key` at the given offsets from T0, checking each was allowed. */
function recordAt(limiter: SlidingWindowLimiter, key: string, offsets: number[]): void {
  for (const offset of offsets) {
    expect(limiter.waitTime(key, T0 + offset)).toBe(0);
    limiter.record(key, T0 + offset);
  }
}

describe('SlidingWindowLimiter', () => {
  it('allows up to the limit in a window, then says how long to wait', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 3, windowMs: MINUTE }]);
    recordAt(limiter, 'u', [0, 10 * SECOND, 20 * SECOND]);

    expect(limiter.waitTime('u', T0 + 30 * SECOND)).toBe(30 * SECOND);
  });

  it('rolls the minute window over: the oldest event leaves after exactly one minute', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 3, windowMs: MINUTE }]);
    recordAt(limiter, 'u', [0, 10 * SECOND, 20 * SECOND]);

    expect(limiter.waitTime('u', T0 + MINUTE - 1)).toBe(1);
    expect(limiter.waitTime('u', T0 + MINUTE)).toBe(0);
    limiter.record('u', T0 + MINUTE);
    // Now the 10 s event is the oldest of three in the window.
    expect(limiter.waitTime('u', T0 + MINUTE + 1)).toBe(10 * SECOND - 1);
  });

  it('never lets a burst straddle a window boundary', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 2, windowMs: MINUTE }]);
    recordAt(limiter, 'u', [59 * SECOND, 59.5 * SECOND]);

    // A fixed window would reset at T0 + 60 s; a sliding one waits until T0 + 119 s.
    expect(limiter.waitTime('u', T0 + MINUTE)).toBe(59 * SECOND);
  });

  it('applies the minute and the day limit together and reports the longer wait', () => {
    const limiter = new SlidingWindowLimiter([
      { limit: 3, windowMs: MINUTE },
      { limit: 5, windowMs: DAY },
    ]);
    recordAt(limiter, 'u', [0, 1 * SECOND, 2 * SECOND]);
    expect(limiter.waitTime('u', T0 + 3 * SECOND)).toBe(57 * SECOND);

    recordAt(limiter, 'u', [2 * MINUTE, 2 * MINUTE + SECOND]);
    // Five today: the next one is allowed once the first event is a day old.
    expect(limiter.waitTime('u', T0 + 10 * MINUTE)).toBe(DAY - 10 * MINUTE);
    expect(limiter.waitTime('u', T0 + DAY)).toBe(0);
  });

  it('rolls the day window over', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 2, windowMs: DAY }]);
    recordAt(limiter, 'u', [0, 6 * 60 * MINUTE]);

    expect(limiter.waitTime('u', T0 + DAY - 1)).toBe(1);
    expect(limiter.waitTime('u', T0 + DAY)).toBe(0);
  });

  it('keeps keys apart', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 1, windowMs: MINUTE }]);
    recordAt(limiter, 'alice', [0]);

    expect(limiter.waitTime('alice', T0)).toBe(MINUTE);
    expect(limiter.waitTime('bob', T0)).toBe(0);
  });

  it('takes back a refunded event', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 1, windowMs: MINUTE }]);
    recordAt(limiter, 'u', [0]);

    limiter.refund('u', T0);
    expect(limiter.waitTime('u', T0)).toBe(0);
    // Refunding something that was never recorded changes nothing.
    limiter.refund('u', T0 + 5);
    limiter.refund('nobody', T0);
    expect(limiter.waitTime('u', T0)).toBe(0);
  });

  it('forgets keys whose events have all expired', () => {
    const limiter = new SlidingWindowLimiter([{ limit: 5, windowMs: MINUTE }]);
    for (let user = 0; user < 1001; user++) {
      limiter.record(`user-${user}`, T0);
    }
    // Still within the window: nothing to forget yet.
    expect(limiter.size).toBe(1001);

    limiter.record('late', T0 + 2 * MINUTE);
    expect(limiter.size).toBe(1);
  });
});
