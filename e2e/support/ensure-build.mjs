// Runs `pnpm build` before the end-to-end tests when the built app is missing. It does not
// rebuild a stale build: after changing the app, run `pnpm build` (or delete the dist folders).
// Skipped with E2E_BASE_URL, where the suite tests an app that is already running.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const required = ['apps/api/dist/main.js', 'apps/web/dist/index.html'];
const missing = required.filter((path) => !existsSync(path));

if (process.env.E2E_BASE_URL || missing.length === 0) {
  process.exit(0);
}

console.log(`e2e: ${missing.join(', ')} missing, running pnpm build`);
const result = spawnSync('pnpm', ['build'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
