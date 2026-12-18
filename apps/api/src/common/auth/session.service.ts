import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, gt, lte, ne, notInArray } from 'drizzle-orm';
import { DatabaseService } from '../../db/database.service.js';
import { sessions, users } from '../../db/schema.js';
import type { AuthUser } from './auth-user.js';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Sessions kept per user. The demo accounts are shared by every visitor, so without a cap their
 * sessions would pile up for a week; a new sign-in ends the oldest beyond this number.
 */
export const MAX_SESSIONS_PER_USER = 50;

/** `last_seen_at` is rewritten at most this often, so reads do not turn into writes. */
const LAST_SEEN_RESOLUTION_MS = 5 * 60 * 1000;

/** 32 random bytes in base64url: exactly 43 characters from this alphabet. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Only this hash is stored, so a copy of the database does not hold usable session tokens. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Opaque server-side sessions (no JWT): the cookie holds a random token, the database holds its
 * SHA-256. A session is checked against the database on every request, so revoking it or
 * changing the user's role or disabled flag takes effect immediately.
 */
@Injectable()
export class SessionService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Starts a session for the user and returns the raw token to put in the cookie. Ends the user's
   * oldest sessions beyond MAX_SESSIONS_PER_USER.
   */
  create(userId: number, now: Date = new Date()): string {
    const token = randomBytes(32).toString('base64url');
    this.database.transaction((tx) => {
      // Housekeeping on every sign-in keeps the table small without a timer.
      tx.delete(sessions).where(lte(sessions.expiresAt, now)).run();
      tx.insert(sessions)
        .values({
          tokenHash: hashToken(token),
          userId,
          createdAt: now,
          expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
          lastSeenAt: now,
        })
        .run();
      // Newest first; the id breaks ties between sessions created in the same millisecond.
      const newest = tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.createdAt), desc(sessions.id))
        .limit(MAX_SESSIONS_PER_USER);
      tx.delete(sessions)
        .where(and(eq(sessions.userId, userId), notInArray(sessions.id, newest)))
        .run();
    });
    return token;
  }

  /**
   * Returns the user behind a token, or null when the token is malformed or unknown, the
   * session has expired, or the user is disabled.
   */
  resolve(token: string, now: Date = new Date()): AuthUser | null {
    if (!TOKEN_PATTERN.test(token)) {
      return null;
    }
    const row = this.database.db
      .select({
        sessionId: sessions.id,
        lastSeenAt: sessions.lastSeenAt,
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isDemo: users.isDemo,
        disabledAt: users.disabledAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)))
      .get();

    if (!row || row.disabledAt !== null) {
      return null;
    }
    if (now.getTime() - row.lastSeenAt.getTime() >= LAST_SEEN_RESOLUTION_MS) {
      this.database.db
        .update(sessions)
        .set({ lastSeenAt: now })
        .where(eq(sessions.id, row.sessionId))
        .run();
    }
    return {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      isDemo: row.isDemo,
    };
  }

  /** Ends one session (sign-out). Unknown tokens are ignored. */
  revoke(token: string): void {
    this.database.db
      .delete(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)))
      .run();
  }

  /**
   * Ends every session of a user (forced sign-out, disabled account, password change).
   * Pass `keepToken` to keep the caller's own session. Returns the number of sessions ended.
   */
  revokeAllForUser(userId: number, keepToken?: string): number {
    const condition = keepToken
      ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashToken(keepToken)))
      : eq(sessions.userId, userId);
    return this.database.db.delete(sessions).where(condition).run().changes;
  }

  /** Deletes expired sessions. Returns how many were deleted. */
  deleteExpired(now: Date = new Date()): number {
    return this.database.db.delete(sessions).where(lte(sessions.expiresAt, now)).run().changes;
  }
}
