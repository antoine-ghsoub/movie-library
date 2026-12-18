import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AppRequest } from '../http/app-request.js';
import { IS_PUBLIC_KEY } from './access.decorators.js';
import { SessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

/**
 * Global guard (second, after the throttler). Resolves the session cookie into `request.user`
 * on every route, then rejects anonymous callers unless the route is `@Public()`.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly cookie: SessionCookie,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AppRequest>();
    const token = this.cookie.read(request);
    request.user = token ? this.sessions.resolve(token) : null;

    if (request.user) {
      return true;
    }
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    throw new UnauthorizedException('Sign in to continue.');
  }
}
