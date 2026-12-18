import {
  applyDecorators,
  createParamDecorator,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiCookieAuth, ApiExtension } from '@nestjs/swagger';
import type { Role } from '../domain.js';
import { ApiProblems } from '../http/api-problems.decorator.js';
import type { AppRequest } from '../http/app-request.js';
import type { AuthUser } from './auth-user.js';

export const IS_PUBLIC_KEY = 'access:public';
export const MIN_ROLE_KEY = 'access:minRole';

/** Name of the cookie security scheme in the OpenAPI document. */
export const SESSION_SECURITY = 'session';

/**
 * Every route states who may call it, with exactly one of these two decorators. A route with
 * neither still requires a signed-in user (SessionGuard is deny-by-default), but the OpenAPI test
 * fails, because both decorators also write the `x-access` extension that documents the rule.
 */

/** Open to anonymous visitors. A valid session cookie still attaches the user. */
export function Public(): MethodDecorator & ClassDecorator {
  return applyDecorators(SetMetadata(IS_PUBLIC_KEY, true), ApiExtension('x-access', 'public'));
}

/** Requires a signed-in user whose role is `minimum` or higher (member < editor < admin). */
export function Roles(minimum: Role): MethodDecorator & ClassDecorator {
  return applyDecorators(
    SetMetadata(MIN_ROLE_KEY, minimum),
    ApiCookieAuth(SESSION_SECURITY),
    ApiExtension('x-access', minimum),
    ApiProblems(401, 403),
  );
}

/**
 * Handler parameter decorator: the signed-in user, or null on a public route without a session.
 * Type it `AuthUser` on `@Roles()` routes and `AuthUser | null` on `@Public()` ones.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser | null =>
    context.switchToHttp().getRequest<AppRequest>().user ?? null,
);
