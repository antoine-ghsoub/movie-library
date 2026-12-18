import { rm } from 'node:fs/promises';
import { runDir } from './env';

/**
 * Deletes this run's temporary folder (database and saved sessions). Playwright stops the app
 * after this hook, and on Windows the open database file cannot be deleted yet; the next run
 * removes what is left (env.ts), so a failure here is not an error.
 */
export default async function globalTeardown(): Promise<void> {
  await rm(runDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}
