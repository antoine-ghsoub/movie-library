// Windows helper for checkouts in deep folders (run it once, before `pnpm install`).
//
// Node 22 on Windows cannot read a package.json or load a native addon (.node file) whose
// absolute path is 260 characters or longer. pnpm keeps every package in a "virtual store"
// at node_modules/.pnpm/<name>/node_modules/<name>/..., so a checkout whose own path is
// longer than about 100 characters crosses that limit and modules fail to load in odd ways.
//
// This script writes a local .npmrc (ignored by git) that moves the virtual store of this
// checkout to a short folder in the user's home directory. Each checkout gets its own
// folder, derived from its path, so git worktrees never share one.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const checkoutRoot = resolve(import.meta.dirname, '..');
const checkoutId = createHash('sha256')
  .update(checkoutRoot.toLowerCase())
  .digest('hex')
  .slice(0, 8);
const virtualStoreDir = join(homedir(), '.pnpm-vs', checkoutId).replaceAll('\\', '/');

writeFileSync(join(checkoutRoot, '.npmrc'), `virtual-store-dir=${virtualStoreDir}\n`);
console.log(`Wrote .npmrc: pnpm virtual store for this checkout is ${virtualStoreDir}`);
console.log('If node_modules already exists, delete it, then run `pnpm install`.');
