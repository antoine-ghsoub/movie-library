import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_HEADER_VALUE = 'XMLHttpRequest';

/** True when the Origin header names the same host (and port) the request was sent to. */
export function originMatchesHost(origin: string, host: string | undefined): boolean {
  if (!host) {
    return false;
  }
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    // "null" (sandboxed frames, some redirects) and garbage are not same-origin.
    return false;
  }
}

/**
 * Global guard (third). The API sends no CORS headers, so a cross-site page cannot make the
 * browser send a custom header; the session cookie is also SameSite=Strict. On top of that,
 * every unsafe method must:
 * - carry `X-Requested-With: XMLHttpRequest` (a plain HTML form cannot set it), and
 * - when the browser sends an Origin header, come from the same host.
 * Applies to public routes too (login CSRF).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) {
      return true;
    }
    if (request.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
      throw new ForbiddenException(`Missing ${CSRF_HEADER}: ${CSRF_HEADER_VALUE} header.`);
    }
    const origin = request.get('Origin');
    // `request.host` is the Host header, or X-Forwarded-Host when TRUST_PROXY is on.
    if (origin !== undefined && !originMatchesHost(origin, request.host)) {
      throw new ForbiddenException('Cross-origin request rejected.');
    }
    return true;
  }
}
