import { describe, expect, it } from 'vitest';
import { QueueRejectedError, SerialQueue } from './serial-queue.js';

/** A promise with its resolve function, to finish a task when the test decides. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const rejection = (reason: string) =>
  expect.objectContaining({ name: 'QueueRejectedError', reason });

describe('SerialQueue', () => {
  it('runs one task at a time, in arrival order', async () => {
    const queue = new SerialQueue({ maxWaiting: 3, maxWaitMs: 1000 });
    const events: string[] = [];
    const first = deferred();

    const results = [
      queue.run(async () => {
        events.push('start 1');
        await first.promise;
        events.push('end 1');
        return 1;
      }),
      queue.run(async () => {
        events.push('start 2');
        return 2;
      }),
      queue.run(async () => {
        events.push('start 3');
        return 3;
      }),
    ];
    expect(queue.busy).toBe(true);
    expect(queue.waitingCount).toBe(2);

    first.resolve();
    expect(await Promise.all(results)).toEqual([1, 2, 3]);
    expect(events).toEqual(['start 1', 'end 1', 'start 2', 'start 3']);
    expect(queue.busy).toBe(false);
  });

  it('moves on to the next task when one fails', async () => {
    const queue = new SerialQueue({ maxWaiting: 3, maxWaitMs: 1000 });

    const failing = queue.run(() => Promise.reject(new Error('boom')));
    const next = queue.run(async () => 'next');

    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('next');
  });

  it('rejects a task as full beyond the maximum number waiting', async () => {
    const queue = new SerialQueue({ maxWaiting: 2, maxWaitMs: 1000 });
    const running = deferred();

    const tasks = [
      queue.run(() => running.promise),
      queue.run(async () => 'a'),
      queue.run(async () => 'b'),
    ];
    await expect(queue.run(async () => 'c')).rejects.toEqual(rejection('full'));

    running.resolve();
    await expect(Promise.all(tasks)).resolves.toEqual([undefined, 'a', 'b']);
  });

  it('rejects a task that waits longer than the wait bound, without running it', async () => {
    const queue = new SerialQueue({ maxWaiting: 3, maxWaitMs: 20 });
    const running = deferred();
    let ran = false;

    const first = queue.run(() => running.promise);
    const waiting = queue.run(async () => {
      ran = true;
    });

    await expect(waiting).rejects.toBeInstanceOf(QueueRejectedError);
    await expect(waiting).rejects.toEqual(rejection('timeout'));
    expect(queue.waitingCount).toBe(0);

    running.resolve();
    await first;
    expect(ran).toBe(false);
  });

  it('on close, aborts the running task, rejects the waiting ones and refuses new ones', async () => {
    const queue = new SerialQueue({ maxWaiting: 3, maxWaitMs: 1000 });
    let runningSignal: AbortSignal | undefined;

    const running = queue.run(
      (signal) =>
        new Promise((_resolve, reject) => {
          runningSignal = signal;
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const waiting = queue.run(async () => 'never');

    queue.close();

    expect(runningSignal?.aborted).toBe(true);
    await expect(running).rejects.toThrow('aborted');
    await expect(waiting).rejects.toEqual(rejection('closed'));
    await expect(queue.run(async () => 'late')).rejects.toEqual(rejection('closed'));
  });
});
