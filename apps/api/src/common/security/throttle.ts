import { applyDecorators, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { minutes, hours, Throttle, type ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AppConfig } from '../../config/app-config.js';

/**
 * Second throttler of POST /auth/login: every sign-in attempt from one IP (an IPv6 client by its
 * /64), whatever the e-mail. Without it, an attacker rotating the e-mail address never meets the
 * per-address limit and can keep the CPU busy with argon2 verifications.
 */
export const LOGIN_PER_IP_THROTTLER = 'login-ip';

/** Route metadata that switches the `login-ip` throttler on; see ThrottleLogin(). */
const LoginPerIpLimit = Reflector.createDecorator<boolean>();
const reflector = new Reflector();

function appliesLoginPerIpLimit(context: ExecutionContext): boolean {
  return reflector.get(LoginPerIpLimit, context.getHandler()) === true;
}

/**
 * HTTP rate limits (in memory, per process, keyed by client IP and route).
 *
 * The throttler named `default` applies to every route. The presets below tighten it on
 * sensitive routes: `@Throttle(THROTTLE_REGISTER)`. The `login-ip` throttler applies only to the
 * routes marked by `@ThrottleLogin()`. A limited request gets a 429 problem with a Retry-After
 * header (see AppThrottlerGuard). Behind a reverse proxy set TRUST_PROXY=true, or every client
 * shares the proxy's IP.
 */
export function throttlerOptions(config: AppConfig): ThrottlerModuleOptions {
  return {
    throttlers: [
      { name: 'default', ttl: minutes(1), limit: 120 },
      {
        name: LOGIN_PER_IP_THROTTLER,
        ttl: minutes(1),
        limit: 20,
        // A throttler's own skipIf replaces the common one below, so it repeats that check.
        skipIf: (context) => config.rateLimitDisabled || !appliesLoginPerIpLimit(context),
      },
    ],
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

/** The login limits: THROTTLE_LOGIN, plus 20 attempts per minute per IP (`login-ip`). */
export function ThrottleLogin(): MethodDecorator {
  return applyDecorators(Throttle(THROTTLE_LOGIN), LoginPerIpLimit(true));
}

/** Registration: 3 accounts per hour per IP. */
export const THROTTLE_REGISTER = { default: { limit: 3, ttl: hours(1) } };

/** Password change (verifies the current password, an argon2 hash): 5 per 15 minutes per IP. */
export const THROTTLE_PASSWORD_CHANGE = { default: { limit: 5, ttl: minutes(15) } };

/**
 * AI search, per IP: 10 per minute. A coarse outer limit only; the per-user and per-address
 * (3/min, 20/day each) and global (6/min, 250/day) AI quotas live in the AI module, which knows
 * the user.
 */
export const THROTTLE_AI = { default: { limit: 10, ttl: minutes(1) } };
