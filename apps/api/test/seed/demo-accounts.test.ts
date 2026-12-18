import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { count, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PasswordService } from '../../src/common/auth/password.service.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import type { AppDatabase } from '../../src/db/connection.js';
import { sessions, users } from '../../src/db/schema.js';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EDITOR_EMAIL,
  DEMO_EDITOR_PASSWORD,
  DEMO_MEMBER_EMAIL,
  DEMO_MEMBER_PASSWORD,
  GENERATED_ADMIN_PASSWORD_LENGTH,
} from '../../src/seed/demo-accounts.js';
import type { SeedSnapshot } from '../../src/seed/seed-snapshot.js';
import { startSeedApp, type SeedApp, type SeedAppOptions } from './seed-app.js';

// Accounts do not depend on the catalog: a one-movie snapshot keeps every boot fast.
const snapshot: SeedSnapshot = {
  version: 'accounts-fixture',
  movies: [
    {
      id: 'Q91001',
      imdbId: null,
      title: 'Fixture',
      year: 2001,
      runtimeMinutes: 90,
      directors: [{ id: 'Q91002', name: 'Fixture Director' }],
      cast: [],
      genres: ['Drama'],
      languages: [],
      countries: [],
      overview: 'A fixture movie.',
      poster: null,
      wikipediaUrl: null,
      sitelinks: 40,
    },
  ],
};

function account(db: AppDatabase, email: string) {
  return db.select().from(users).where(eq(users.email, email)).get();
}

function sessionCount(db: AppDatabase, userId: number): number {
  return (
    db.select({ value: count() }).from(sessions).where(eq(sessions.userId, userId)).get()?.value ??
    0
  );
}

describe('demo accounts', () => {
  let dataDir: string;
  let app: SeedApp | undefined;

  const start = async (env: SeedAppOptions['env'] = {}) => {
    await app?.close();
    app = await startSeedApp({ dataDir, env, snapshot });
    return app;
  };
  const verify = (hash: string, password: string) =>
    app!.app.get(PasswordService).verify(hash, password);
  const generatedPasswordWarnings = (seedApp: SeedApp) =>
    seedApp.logs.filter(
      (entry) =>
        entry.level === 'warn' &&
        entry.context === 'SeedService' &&
        entry.message.includes(DEMO_ADMIN_EMAIL),
    );

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'movielib-accounts-'));
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('creates the member and editor once, with their public passwords', async () => {
    const { db } = await start();
    const member = account(db, DEMO_MEMBER_EMAIL)!;
    const editor = account(db, DEMO_EDITOR_EMAIL)!;
    expect(member).toMatchObject({ role: 'member', displayName: 'Demo Member', isDemo: true });
    expect(editor).toMatchObject({ role: 'editor', displayName: 'Demo Editor', isDemo: true });
    expect(member.disabledAt).toBeNull();
    expect(await verify(member.passwordHash, DEMO_MEMBER_PASSWORD)).toBe(true);
    expect(await verify(editor.passwordHash, DEMO_EDITOR_PASSWORD)).toBe(true);

    // A changed hash is left alone on the next start, not reset to the demo password.
    const changedHash = await app!.app.get(PasswordService).hash('changed-member-password');
    db.update(users).set({ passwordHash: changedHash }).where(eq(users.id, member.id)).run();
    const userCount = db.select({ value: count() }).from(users).get()?.value;
    const restarted = await start();

    expect(account(restarted.db, DEMO_MEMBER_EMAIL)?.passwordHash).toBe(changedHash);
    expect(account(restarted.db, DEMO_EDITOR_EMAIL)?.passwordHash).toBe(editor.passwordHash);
    expect(restarted.db.select({ value: count() }).from(users).get()?.value).toBe(userCount);
  });

  it('uses ADMIN_PASSWORD, and applies a new value on restart by ending admin sessions', async () => {
    const first = await start({ ADMIN_PASSWORD: 'first-admin-password' });
    const admin = account(first.db, DEMO_ADMIN_EMAIL)!;
    expect(admin).toMatchObject({ role: 'admin', displayName: 'Demo Admin', isDemo: true });
    expect(await verify(admin.passwordHash, 'first-admin-password')).toBe(true);
    expect(generatedPasswordWarnings(first)).toEqual([]);

    // Same value: the hash and the admin's sessions survive the restart.
    first.app.get(SessionService).create(admin.id);
    const same = await start({ ADMIN_PASSWORD: 'first-admin-password' });
    expect(account(same.db, DEMO_ADMIN_EMAIL)?.passwordHash).toBe(admin.passwordHash);
    expect(sessionCount(same.db, admin.id)).toBe(1);

    // New value: the password is replaced and every admin session ends.
    const rotated = await start({ ADMIN_PASSWORD: 'second-admin-password' });
    const updated = account(rotated.db, DEMO_ADMIN_EMAIL)!;
    expect(await verify(updated.passwordHash, 'second-admin-password')).toBe(true);
    expect(await verify(updated.passwordHash, 'first-admin-password')).toBe(false);
    expect(sessionCount(rotated.db, admin.id)).toBe(0);
    expect(rotated.logs.some((entry) => entry.message.startsWith('ADMIN_PASSWORD changed'))).toBe(
      true,
    );
  });

  it('without ADMIN_PASSWORD, generates an admin password and logs it exactly once', async () => {
    const first = await start();
    const warnings = generatedPasswordWarnings(first);
    expect(warnings).toHaveLength(1);
    const password = /password "([^"]+)"/.exec(warnings[0]!.message)?.[1];
    expect(password).toHaveLength(GENERATED_ADMIN_PASSWORD_LENGTH);
    expect(warnings[0]!.message).toContain('shown only this once');

    const admin = account(first.db, DEMO_ADMIN_EMAIL)!;
    expect(admin.role).toBe('admin');
    expect(await verify(admin.passwordHash, password!)).toBe(true);

    const restarted = await start();
    expect(generatedPasswordWarnings(restarted)).toEqual([]);
    expect(account(restarted.db, DEMO_ADMIN_EMAIL)?.passwordHash).toBe(admin.passwordHash);
  });

  it('switching ADMIN_PASSWORD on later replaces the generated password', async () => {
    await start();
    const configured = await start({ ADMIN_PASSWORD: 'chosen-admin-password' });
    const admin = account(configured.db, DEMO_ADMIN_EMAIL)!;
    expect(await verify(admin.passwordHash, 'chosen-admin-password')).toBe(true);
    expect(generatedPasswordWarnings(configured)).toEqual([]);
  });
});
