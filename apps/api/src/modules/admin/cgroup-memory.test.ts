import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readCgroupMemory } from './cgroup-memory.js';

describe('readCgroupMemory', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'movielib-cgroup-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reads the cgroup v2 counters', () => {
    writeFileSync(join(root, 'memory.current'), '157286400\n');
    writeFileSync(join(root, 'memory.peak'), '209715200\n');
    writeFileSync(join(root, 'memory.max'), '536870912\n');

    expect(readCgroupMemory(root)).toEqual({
      currentBytes: 157286400,
      peakBytes: 209715200,
      limitBytes: 536870912,
    });
  });

  it('reports "max" (no limit) and unreadable values as null', () => {
    writeFileSync(join(root, 'memory.current'), 'not a number\n');
    writeFileSync(join(root, 'memory.max'), 'max\n');

    expect(readCgroupMemory(root)).toEqual({
      currentBytes: null,
      peakBytes: null,
      limitBytes: null,
    });
  });

  it('returns nulls where the files do not exist (outside a container)', () => {
    expect(readCgroupMemory(join(root, 'missing'))).toEqual({
      currentBytes: null,
      peakBytes: null,
      limitBytes: null,
    });
  });
});
