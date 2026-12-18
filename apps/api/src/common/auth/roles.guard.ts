import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '../domain.js';
import type { AppRequest } from '../http/app-request.js';
import { MIN_ROLE_KEY } from './access.decorators.js';
import { hasRole } from './auth-user.js';

/** Global guard (last). Enforces `@Roles(minimum)` against the user SessionGuard attached. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const minimum = this.reflector.getAllAndOverride<Role | undefined>(MIN_ROLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!minimum) {
      return true;
    }
    const user = context.switchToHttp().getRequest<AppRequest>().user;
    if (!user) {
      throw new UnauthorizedException('Sign in to continue.');
    }
    if (!hasRole(user.role, minimum)) {
      throw new ForbiddenException(`This action requires the ${minimum} role.`);
    }
    return true;
  }
}
