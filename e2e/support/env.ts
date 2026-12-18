import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Where the suite runs, decided once in the Playwright runner process.
 *
 * playwright.config.ts is evaluated again in every worker process. Values generated at run time
 * (the temporary folder, the admin password, the AI key) are therefore written to process.env the
 * first time, and the workers, which inherit the runner's environment, read them back instead of
 * generating new ones.
 */

/** Ports of the app and the AI stub started by the suite (4100 and 5173 belong to others). */
export const APP_PORT = 4310;
export const AI_STUB_PORT = 4311;

/**
 * Browsers treat localhost and 127.0.0.1 as secure contexts, but the real server is plain HTTP on
 * a public address. The browser therefore opens the app under this name, which Chromium maps to
 * 127.0.0.1 (see `--host-resolver-rules` in playwright.config.ts): not a secure context, exactly
 * like production, so secure-context-only APIs fail here too.
 */
export const APP_HOSTNAME = 'movielib.test';

const externalBaseUrl = process.env.E2E_BASE_URL?.replace(/\/+$/, '') || null;

/** True when the suite runs against an app that is already running (E2E_BASE_URL). */
export const isExternal = externalBaseUrl !== null;

/** URL the browser opens. */
export const baseURL = externalBaseUrl ?? `http://${APP_HOSTNAME}:${APP_PORT}`;

/** URL for requests made from Node (the `request` fixture, setup steps): no custom DNS there. */
export const apiBaseURL = externalBaseUrl ?? `http://127.0.0.1:${APP_PORT}`;

export const aiStubURL = `http://127.0.0.1:${AI_STUB_PORT}`;

/** Reason used to skip the specs that need to steer the AI stub. */
export const NEEDS_AI_STUB =
  'Needs the local AI stub, which only runs when the suite starts the app itself (no E2E_BASE_URL).';

function generated(name: string, make: () => string): string {
  const existing = process.env[name];
  if (existing) return existing;
  const value = make();
  process.env[name] = value;
  return value;
}

const RUN_DIR_PREFIX = 'movielib-e2e-';

/**
 * Deletes the folders of earlier runs. The global teardown runs before Playwright stops the app,
 * so on Windows it cannot delete the open database; the next run does it instead. Only one run
 * can be active at a time (fixed ports), so no folder still in use is touched.
 */
function removeEarlierRunDirs(): void {
  for (const name of readdirSync(tmpdir())) {
    if (name.startsWith(RUN_DIR_PREFIX)) {
      try {
        rmSync(join(tmpdir(), name), { recursive: true, force: true, maxRetries: 2 });
      } catch {
        // Still locked by a process that has not exited yet: the next run tries again.
      }
    }
  }
}

/**
 * Temporary folder for this run: the database (data/), the saved sessions (auth/) and a copy of
 * the built SPA (web/).
 *
 * Why a copy: the API sends files with Express's res.sendFile, which refuses any absolute path
 * with a folder starting with a dot. A checkout under such a folder (a git worktree in
 * `.claude/worktrees/`, `~/.cache/...`) would answer 404 for every page. The image's /app path
 * has none, so production is not affected; the copy keeps the suite independent of where the
 * repository lives.
 */
export const runDir = generated('E2E_RUN_DIR', () => {
  removeEarlierRunDirs();
  const dir = mkdtempSync(join(tmpdir(), RUN_DIR_PREFIX));
  if (!isExternal && existsSync('apps/web/dist/index.html')) {
    cpSync('apps/web/dist', join(dir, 'web'), { recursive: true });
  }
  return dir;
});
export const dataDir = join(runDir, 'data');
export const authDir = join(runDir, 'auth');
export const webDistCopy = join(runDir, 'web');
mkdirSync(authDir, { recursive: true });

/**
 * Admin password. Locally a fresh random value per run (never committed). Against a running app
 * set E2E_ADMIN_PASSWORD to its ADMIN_PASSWORD, unless that app publishes it in GET /meta.
 */
export const adminPassword = isExternal
  ? (process.env.E2E_ADMIN_PASSWORD ?? null)
  : generated('E2E_ADMIN_PASSWORD', () => randomBytes(18).toString('base64url'));

/** Key shared by the app and the AI stub for this run only. */
export const aiStubKey = generated('E2E_AI_STUB_KEY', () => randomBytes(24).toString('base64url'));

export const storageStatePath = (role: 'member' | 'editor' | 'admin') =>
  join(authDir, `${role}.json`);
