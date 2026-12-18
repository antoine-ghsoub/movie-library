import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Where a container sees its own cgroup v2 files. */
export const CGROUP_ROOT = '/sys/fs/cgroup';

export interface CgroupMemory {
  currentBytes: number | null;
  peakBytes: number | null;
  limitBytes: number | null;
}

/**
 * Reads a cgroup counter. Null when the file is missing (Windows, macOS, a host without cgroup
 * v2, a kernel without memory.peak) or holds no byte count, such as "max" for "no limit".
 */
function readBytes(path: string): number | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8').trim();
  } catch {
    return null;
  }
  return /^\d+$/.test(text) ? Number(text) : null;
}

/** The container's memory use, peak and limit, as the kernel accounts them. */
export function readCgroupMemory(root: string = CGROUP_ROOT): CgroupMemory {
  return {
    currentBytes: readBytes(join(root, 'memory.current')),
    peakBytes: readBytes(join(root, 'memory.peak')),
    limitBytes: readBytes(join(root, 'memory.max')),
  };
}
