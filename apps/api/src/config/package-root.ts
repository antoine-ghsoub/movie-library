import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Finds the API package root: the nearest directory above this file that holds a package.json.
 *
 * The same lookup works in the three places the code runs:
 * - Vitest runs the TypeScript sources: apps/api/src/config -> apps/api
 * - `node dist/main.js` in development:  apps/api/dist/config -> apps/api
 * - the container, where the package is deployed to /app: /app/dist/config -> /app
 */
function findPackageRoot(startDir: string): string {
  let dir = startDir;
  while (!existsSync(join(dir, 'package.json'))) {
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`No package.json found above ${startDir}`);
    }
    dir = parent;
  }
  return dir;
}

/** Absolute path of the API package root (the directory with migrations/, seed/ and dist/). */
export const PACKAGE_ROOT = findPackageRoot(dirname(fileURLToPath(import.meta.url)));

/** Resolves a path relative to the API package root. Absolute paths are returned unchanged. */
export function fromPackageRoot(...segments: string[]): string {
  return resolve(PACKAGE_ROOT, ...segments);
}
