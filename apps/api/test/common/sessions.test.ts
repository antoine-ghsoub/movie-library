import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_TTL_MS, SessionService } from '../../src/common/auth/session.service.js';
import { sessions, users } from '../../src/db/schema.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { createUser } from '../helpers/factories.js';

const MINUTE = 60 * 1000;

describe('SessionService', () => {
  let t: TestApp;
  let service: SessionService;

  beforeAll(async () => {
    t = await createTestApp();
    service = t.app.get(SessionService);
  });

  afterAll(async () => {
    await t.close();
  });

  const sessionRow = (token: string) =>
    t.db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, createHash('sha256').update(token).digest('hex')))
      .get();

  it('creates a 32-byte base64url token and stores only its SHA-256, for 7 days', () => {
    const user = createUser(t.db);
    const now = new Date('2026-12-18T10:00:00.000Z');

    const token = service.create(user.id, now);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = sessionRow(token);
    expect(row).toMatchObject({ userId: user.id, createdAt: now, lastSeenAt: now });
    expect(row?.expiresAt.getTime()).toBe(now.getTime() + SESSION_TTL_MS);
    expect(JSON.stringify(t.db.select().from(sessions).all())).not.toContain(token);
  });

  it('resolves a token to the user, with the role read from the database', () => {
    const user = createUser(t.db, { role: 'editor', isDemo: true });
    const token = service.create(user.id);

    expect(service.resolve(token)).toEqual({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: 'editor',
      isDemo: true,
    });

    t.db.update(users).set({ role: 'admin' }).where(eq(users.id, user.id)).run();
    expect(service.resolve(token)?.role).toBe('admin');
  });

  it('returns null for unknown and malformed tokens', () => {
    expect(service.resolve('A'.repeat(43))).toBeNull();
    expect(service.resolve('short')).toBeNull();
    expect(service.resolve('')).toBeNull();
  });

  it('returns null once the session has expired', () => {
    const user = createUser(t.db);
    const createdAt = new Date('2026-12-01T00:00:00.000Z');
    const token = service.create(user.id, createdAt);

    expect(
      service.resolve(token, new Date(createdAt.getTime() + SESSION_TTL_MS - 1)),
    ).not.toBeNull();
    expect(service.resolve(token, new Date(createdAt.getTime() + SESSION_TTL_MS))).toBeNull();
  });

  it('returns null for a disabled user', () => {
    const user = createUser(t.db, { disabled: true });

    expect(service.resolve(service.create(user.id))).toBeNull();
  });

  it('writes last_seen_at at most every 5 minutes', () => {
    const user = createUser(t.db);
    const start = new Date('2026-12-18T10:00:00.000Z');
    const token = service.create(user.id, start);

    service.resolve(token, new Date(start.getTime() + 4 * MINUTE));
    expect(sessionRow(token)?.lastSeenAt).toEqual(start);

    const later = new Date(start.getTime() + 6 * MINUTE);
    service.resolve(token, later);
    expect(sessionRow(token)?.lastSeenAt).toEqual(later);
  });

  it('revokes one session', () => {
    const user = createUser(t.db);
    const token = service.create(user.id);

    service.revoke(token);

    expect(service.resolve(token)).toBeNull();
  });

  it('revokes all sessions of a user, optionally keeping the current one', () => {
    const user = createUser(t.db);
    const other = createUser(t.db);
    const [a, b, c] = [service.create(user.id), service.create(user.id), service.create(user.id)];
    const othersToken = service.create(other.id);

    expect(service.revokeAllForUser(user.id, c)).toBe(2);
    expect([a, b, c].map((token) => service.resolve(token) !== null)).toEqual([false, false, true]);

    expect(service.revokeAllForUser(user.id)).toBe(1);
    expect(service.resolve(c)).toBeNull();
    expect(service.resolve(othersToken)).not.toBeNull();
  });

  it('deletes expired sessions, and create() does so too', () => {
    const user = createUser(t.db);
    const expired = service.create(user.id, new Date(Date.now() - SESSION_TTL_MS - MINUTE));
    expect(sessionRow(expired)).toBeDefined();

    service.create(user.id);

    expect(sessionRow(expired)).toBeUndefined();
    expect(service.deleteExpired()).toBe(0);
  });
});
