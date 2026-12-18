/** Rejection of Semaphore.run() when no slot is free and the waiting line is full. */
export class SemaphoreFullError extends Error {
  constructor() {
    super('No slot is free and the waiting line is full');
    this.name = 'SemaphoreFullError';
  }
}

export interface SemaphoreOptions {
  /**
   * How many tasks may wait for a slot. When that many already wait, run() rejects at once with
   * SemaphoreFullError instead of queueing. Unbounded when omitted.
   */
  maxWaiting?: number;
}

/**
 * Limits how many async tasks run at once; the others wait in arrival order, in a line that can be
 * bounded. Used to cap concurrent argon2 hashes (each takes 19 MiB of memory and a CPU core).
 */
export class Semaphore {
  private running = 0;
  private readonly waiting: Array<() => void> = [];
  private readonly maxWaiting: number;

  constructor(
    private readonly capacity: number,
    options: SemaphoreOptions = {},
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new Error('Semaphore capacity must be a positive integer');
    }
    const maxWaiting = options.maxWaiting ?? Infinity;
    if (maxWaiting !== Infinity && (!Number.isInteger(maxWaiting) || maxWaiting < 0)) {
      throw new Error('Semaphore maxWaiting must be a non-negative integer');
    }
    this.maxWaiting = maxWaiting;
  }

  /** Number of tasks waiting for a slot. */
  get queued(): number {
    return this.waiting.length;
  }

  /**
   * Runs `task` once a slot is free. When the line is full the task is never run and the returned
   * promise rejects with SemaphoreFullError.
   */
  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.running < this.capacity) {
      this.running++;
      return Promise.resolve();
    }
    if (this.waiting.length >= this.maxWaiting) {
      return Promise.reject(new SemaphoreFullError());
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) {
      // Hand the slot straight to the next task: `running` stays the same.
      next();
    } else {
      this.running--;
    }
  }
}
