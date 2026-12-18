import { minutes, hours, type ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AppConfig } from '../../config/app-config.js';

/**
 * HTTP rate limits (in memory, per process, keyed by client IP and route).
 *
 * One throttler named `default` applies to every route. The presets below tighten it on
 * sensitive routes: `@Throttle(THROTTLE_LOGIN)`. A limited request gets a 429 problem with a
 * Retry-After header. Behind a reverse proxy set TRUST_PROXY=true, or every client shares the
 * proxy's IP.
 */
export function throttlerOptions(config: AppConfig): ThrottlerModuleOptions {
  return {
    throttlers: [{ name: 'default', ttl: minutes(1), limit: 120 }],
    // RATE_LIMIT_DISABLED exists for load tests, which send far more than 120 requests a minute.
    skipIf: () => config.rateLimitDisabled,
  };
}

/** Login: 5 attempts per minute per IP and e-mail address. */
export const THROTTLE_LOGIN = {
  default: {
    limit: 5,
    ttl: minutes(1),
    // Runs before the ValidationPipe, so the body is still untrusted JSON.
    getTracker: (raw: Record<string, unknown>) => {
      const request = raw as unknown as Request;
      const body = request.body as { email?: unknown } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      return `${request.ip ?? ''}|${email}`;
    },
  },
};

/** Registration: 3 accounts per hour per IP. */
export const THROTTLE_REGISTER = { default: { limit: 3, ttl: hours(1) } };

/** Password change (verifies the current password, an argon2 hash): 5 per 15 minutes per IP. */
export const THROTTLE_PASSWORD_CHANGE = { default: { limit: 5, ttl: minutes(15) } };

/**
 * AI search, per IP: 10 per minute. A coarse outer limit only; the per-user (3/min, 20/day) and
 * global (6/min, 250/day) AI quotas live in the AI module, which knows the user.
 */
export const THROTTLE_AI = { default: { limit: 10, ttl: minutes(1) } };
