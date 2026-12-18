import { Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { SESSION_TTL_MS } from './session.service.js';

/**
 * Reads, sets and clears the session cookie.
 *
 * HttpOnly (no script access), SameSite=Strict (never sent on cross-site requests), Path=/.
 * With COOKIE_SECURE=true it is also Secure and named `__Host-sid`: browsers then refuse it
 * unless it came over HTTPS, without a Domain, for Path=/. The production server is plain HTTP,
 * so the default is `sid` without Secure.
 *
 * In a controller: `@Res({ passthrough: true }) response: Response`, then `cookie.set(response, token)`.
 */
@Injectable()
export class SessionCookie {
  readonly name: string;
  private readonly options: CookieOptions;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.name = config.cookieSecure ? '__Host-sid' : 'sid';
    this.options = { httpOnly: true, sameSite: 'strict', path: '/', secure: config.cookieSecure };
  }

  read(request: Request): string | null {
    const value: unknown = request.cookies?.[this.name];
    return typeof value === 'string' && value !== '' ? value : null;
  }

  set(response: Response, token: string): void {
    response.cookie(this.name, token, { ...this.options, maxAge: SESSION_TTL_MS });
  }

  clear(response: Response): void {
    response.clearCookie(this.name, this.options);
  }
}
