import { describe, expect, it } from 'vitest';
import { InflightRequests, LruCache } from './lru-cache.js';

const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);
const HOUR = 60 * 60 * 1000;

describe('LruCache', () => {
  it('returns what was stored until the time to live has passed', () => {
    const cache = new LruCache<string>({ maxEntries: 10, ttlMs: 24 * HOUR });
    cache.set('90s sci-fi', 'answer', T0);

    expect(cache.get('90s sci-fi', T0 + 24 * HOUR - 1)).toBe('answer');
    expect(cache.get('90s sci-fi', T0 + 24 * HOUR)).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('evicts the least recently used entry when full', () => {
    const cache = new LruCache<number>({ maxEntries: 2, ttlMs: HOUR });
    cache.set('a', 1, T0);
    cache.set('b', 2, T0);
    cache.get('a', T0); // "a" is now more recent than "b"
    cache.set('c', 3, T0);

    expect(cache.get('b', T0)).toBeUndefined();
    expect(cache.get('a', T0)).toBe(1);
    expect(cache.get('c', T0)).toBe(3);
    expect(cache.size).toBe(2);
  });

  it('replaces an entry and restarts its time to live', () => {
    const cache = new LruCache<number>({ maxEntries: 2, ttlMs: HOUR });
    cache.set('a', 1, T0);
    cache.set('a', 2, T0 + HOUR - 1);

    expect(cache.get('a', T0 + HOUR + 1)).toBe(2);
    expect(cache.size).toBe(1);
  });

  it('holds at most maxEntries entries', () => {
    const cache = new LruCache<number>({ maxEntries: 200, ttlMs: HOUR });
    for (let i = 0; i < 500; i++) {
      cache.set(`query ${i}`, i, T0);
    }

    expect(cache.size).toBe(200);
    expect(cache.get('query 299', T0)).toBeUndefined();
    expect(cache.get('query 300', T0)).toBe(300);
  });
});

describe('InflightRequests', () => {
  it('shares one running task between identical requests', async () => {
    const inflight = new InflightRequests<string>();
    let calls = 0;
    let finish!: (value: string) => void;
    const task = () => {
      calls++;
      return new Promise<string>((resolve) => (finish = resolve));
    };

    const first = inflight.run('q', task);
    const second = inflight.get('q');
    expect(second).toBe(first);
    expect(inflight.get('other')).toBeUndefined();

    finish('answer');
    await expect(Promise.all([first, second])).resolves.toEqual(['answer', 'answer']);
    expect(calls).toBe(1);
  });

  it('forgets the task once it has settled, whether it succeeded or failed', async () => {
    const inflight = new InflightRequests<string>();

    await inflight.run('ok', async () => 'done');
    expect(inflight.get('ok')).toBeUndefined();

    await expect(inflight.run('bad', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(inflight.get('bad')).toBeUndefined();
  });
});
