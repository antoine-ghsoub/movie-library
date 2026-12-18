/**
 * Why the queue did not run a task:
 * - `full`: too many tasks already waiting;
 * - `timeout`: the task waited longer than the wait bound for its turn;
 * - `closed`: the queue was closed (the application is shutting down).
 */
export type QueueRejection = 'full' | 'timeout' | 'closed';

export class QueueRejectedError extends Error {
  constructor(readonly reason: QueueRejection) {
    super(`Queue rejected the task: ${reason}`);
    this.name = 'QueueRejectedError';
  }
}

export interface SerialQueueOptions {
  /** Tasks allowed to wait while one runs; one more is rejected as `full`. */
  maxWaiting: number;
  /** How long a task may wait for its turn before it is rejected as `timeout`. */
  maxWaitMs: number;
}

interface Waiter {
  start(): void;
  reject(reason: QueueRejection): void;
}

/**
 * Runs async tasks one at a time, in arrival order, with a short bounded waiting line.
 *
 * The AI key allows one request at a time, and a call takes about 10 seconds, so a long line
 * would only make users wait for an answer that is likely to come too late: past `maxWaiting`,
 * or after `maxWaitMs` in line, a task is rejected and the caller answers without the AI.
 *
 * Each task receives an AbortSignal; `close()` aborts the running task and rejects every waiter.
 */
export class SerialQueue {
  private readonly waiting: Waiter[] = [];
  /** Controller of the running task; null when the queue is idle. */
  private running: AbortController | null = null;
  private closed = false;

  constructor(private readonly options: SerialQueueOptions) {}

  /** Number of tasks waiting for their turn. */
  get waitingCount(): number {
    return this.waiting.length;
  }

  get busy(): boolean {
    return this.running !== null;
  }

  run<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.closed) {
      return Promise.reject(new QueueRejectedError('closed'));
    }
    if (!this.busy) {
      return this.start(task);
    }
    if (this.waiting.length >= this.options.maxWaiting) {
      return Promise.reject(new QueueRejectedError('full'));
    }

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.waiting.indexOf(waiter);
        if (index >= 0) {
          this.waiting.splice(index, 1);
        }
        reject(new QueueRejectedError('timeout'));
      }, this.options.maxWaitMs);

      const waiter: Waiter = {
        start: () => {
          clearTimeout(timer);
          this.start(task).then(resolve, reject);
        },
        reject: (reason) => {
          clearTimeout(timer);
          reject(new QueueRejectedError(reason));
        },
      };
      this.waiting.push(waiter);
    });
  }

  /** Aborts the running task and rejects every waiting one. Later `run` calls are rejected. */
  close(): void {
    this.closed = true;
    this.running?.abort();
    for (const waiter of this.waiting.splice(0)) {
      waiter.reject('closed');
    }
  }

  private async start<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    this.running = controller;
    try {
      return await task(controller.signal);
    } finally {
      this.running = null;
      // Hand the slot to the next waiter, if any (it sets `running` again synchronously).
      this.waiting.shift()?.start();
    }
  }
}
