import type { Request } from 'express';
import type { AuthUser } from '../auth/auth-user.js';

/** The Express request with the fields this app's middleware and guards attach. */
export interface AppRequest extends Request {
  /** Set by the request ID middleware, before anything else runs. */
  requestId: string;
  /** Set by SessionGuard: the signed-in user, or null. Undefined only before the guard ran. */
  user?: AuthUser | null;
}
