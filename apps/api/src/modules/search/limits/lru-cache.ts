interface Entry<V> {
  value: V;
  expiresAt: number;
}

export interface LruCacheOptions {
  maxEntries: number;
  ttlMs: number;
}

/**
 * Small in-memory LRU cache with a time to live. A Map iterates in insertion order, so
 * re-inserting a key on every read keeps the least recently used entry first, where eviction
 * takes it from. The caller passes `now` (unix ms).
 */
export class LruCache<V> {
  private readonly entries = new Map<string, Entry<V>>();

  constructor(private readonly options: LruCacheOptions) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string, now: number): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    this.entries.delete(key);
    if (entry.expiresAt <= now) {
      return undefined;
    }
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, now: number): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: now + this.options.ttlMs });
    while (this.entries.size > this.options.maxEntries) {
      const leastRecent = this.entries.keys().next().value as string;
      this.entries.delete(leastRecent);
    }
  }

  /** Removes every entry. */
  clear(): void {
    this.entries.clear();
  }
}

/**
 * In-flight de-duplication: while a task for a key is running, callers asking for the same key
 * get the same promise instead of starting a second task. The entry is removed once it settles.
 */
export class InflightRequests<V> {
  private readonly pending = new Map<string, Promise<V>>();

  /** The running task's promise for `key`, if there is one. */
  get(key: string): Promise<V> | undefined {
    return this.pending.get(key);
  }

  /** Starts `task` and shares its promise under `key` until it settles. */
  run(key: string, task: () => Promise<V>): Promise<V> {
    const promise = task().finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }
}
