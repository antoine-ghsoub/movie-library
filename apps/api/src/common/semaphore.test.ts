import { describe, expect, it } from 'vitest';
import { Semaphore, SemaphoreFullError } from './semaphore.js';

/** A promise plus the function that resolves it, to control when a task finishes. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('Semaphore', () => {
  it('never runs more than `capacity` tasks at once, and runs the rest in order', async () => {
    const semaphore = new Semaphore(2);
    const gates = [deferred(), deferred(), deferred(), deferred()];
    const started: number[] = [];

    const runs = gates.map((gate, index) =>
      semaphore.run(async () => {
        started.push(index);
        await gate.promise;
        return index;
      }),
    );

    await tick();
    expect(started).toEqual([0, 1]);
    expect(semaphore.queued).toBe(2);

    gates[1]?.resolve();
    await tick();
    expect(started).toEqual([0, 1, 2]);

    gates[0]?.resolve();
    gates[2]?.resolve();
    gates[3]?.resolve();
    await expect(Promise.all(runs)).resolves.toEqual([0, 1, 2, 3]);
    expect(semaphore.queued).toBe(0);
  });

  it('releases the slot when a task fails', async () => {
    const semaphore = new Semaphore(1);

    await expect(semaphore.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');

    await expect(semaphore.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });

  it('rejects a capacity below 1', () => {
    expect(() => new Semaphore(0)).toThrow();
  });

  describe('with a bounded waiting line', () => {
    it('rejects a task at once when the line is full, without running it', async () => {
      const semaphore = new Semaphore(1, { maxWaiting: 1 });
      const gate = deferred();
      const running = semaphore.run(() => gate.promise);
      const waiting = semaphore.run(() => Promise.resolve('waited'));
      let ranExtra = false;

      await expect(
        semaphore.run(async () => {
          ranExtra = true;
        }),
      ).rejects.toBeInstanceOf(SemaphoreFullError);

      expect(ranExtra).toBe(false);
      expect(semaphore.queued).toBe(1);
      gate.resolve();
      await running;
      await expect(waiting).resolves.toBe('waited');
    });

    it('takes tasks again once the line has room, and keeps their order', async () => {
      const semaphore = new Semaphore(1, { maxWaiting: 2 });
      const gates = [deferred(), deferred(), deferred()];
      const started: number[] = [];
      const task = (index: number) => async () => {
        started.push(index);
        await gates[index]?.promise;
        return index;
      };

      const first = [semaphore.run(task(0)), semaphore.run(task(1)), semaphore.run(task(2))];
      await expect(semaphore.run(task(3))).rejects.toBeInstanceOf(SemaphoreFullError);

      gates[0]?.resolve();
      await tick();
      // Task 1 holds the slot and task 2 waits, so there is room for one more.
      expect(started).toEqual([0, 1]);
      const late = semaphore.run(() => Promise.resolve(4));
      expect(semaphore.queued).toBe(2);

      gates[1]?.resolve();
      gates[2]?.resolve();
      await expect(Promise.all([...first, late])).resolves.toEqual([0, 1, 2, 4]);
      expect(started).toEqual([0, 1, 2]);
      expect(semaphore.queued).toBe(0);
    });

    it('with maxWaiting 0, only runs tasks that find a free slot', async () => {
      const semaphore = new Semaphore(2, { maxWaiting: 0 });
      const gate = deferred();
      const held = [semaphore.run(() => gate.promise), semaphore.run(() => gate.promise)];

      await expect(semaphore.run(() => Promise.resolve())).rejects.toBeInstanceOf(
        SemaphoreFullError,
      );

      gate.resolve();
      await Promise.all(held);
      await expect(semaphore.run(() => Promise.resolve('free'))).resolves.toBe('free');
    });

    it('rejects a negative or fractional maxWaiting', () => {
      expect(() => new Semaphore(1, { maxWaiting: -1 })).toThrow();
      expect(() => new Semaphore(1, { maxWaiting: 1.5 })).toThrow();
    });
  });
});
