import { randomBytes } from 'node:crypto';
import {
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { PasswordService } from '../../common/auth/password.service.js';
import { SessionService } from '../../common/auth/session.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { isUniqueViolation } from '../../common/http/to-problem.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { DatabaseService } from '../../db/database.service.js';
import { UsersRepository, type UserRecord } from '../users/users.repository.js';

/**
 * Registration closes once this many accounts exist (all roles, demo accounts included): a public
 * demo server on a small disk should not grow without bound.
 */
export const MAX_USERS = 1000;
/** Demo accounts live here (`member@demo.local`, …); nobody can register an address in it. */
export const RESERVED_EMAIL_DOMAIN = '@demo.local';

/** The same detail for an unknown e-mail, a wrong password and a disabled account. */
export const INVALID_CREDENTIALS = 'Wrong e-mail address or password.';

export interface RegisterInput {
  email: string;
  displayName: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

/** A user who just signed in, with the raw session token for the cookie. */
export interface SignedIn {
  user: AuthUser;
  token: string;
}

function toAuthUser(row: UserRecord): AuthUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    isDemo: row.isDemo,
  };
}

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  /**
   * Hash of a random password nobody knows. Signing in with an unknown e-mail verifies against it,
   * so that it takes as long as a wrong password for a real account and does not reveal which
   * addresses are registered. Computed at bootstrap: hashing is async and must not run in the
   * constructor (the OpenAPI script builds the app without starting it).
   */
  private dummyHash: string | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly database: DatabaseService,
    private readonly users: UsersRepository,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.dummyHash = await this.passwords.hash(randomBytes(32).toString('base64url'));
  }

  /** Creates a member account and signs it in. */
  async register(input: RegisterInput, previousToken: string | null): Promise<SignedIn> {
    if (!this.config.registrationEnabled) {
      throw new ForbiddenException('Registration is closed on this server.');
    }
    // The seeder owns this domain: an account registered there first would block a demo account.
    if (input.email.endsWith(RESERVED_EMAIL_DOMAIN)) {
      throw new ProblemException({
        status: HttpStatus.BAD_REQUEST,
        detail: 'This e-mail address is reserved for the demo accounts.',
        errors: [{ path: 'email', message: 'email uses a reserved domain' }],
      });
    }
    // Before the transaction: hashing is async, and a transaction callback must be synchronous.
    const passwordHash = await this.passwords.hash(input.password);

    const user = this.database.transaction((tx) => {
      // Counted in the transaction, so two concurrent sign-ups cannot both take the last place.
      if (this.users.count(tx) >= MAX_USERS) {
        throw new ForbiddenException(
          'This server has reached its account limit, so registration is closed.',
        );
      }
      try {
        return this.users.insert(tx, {
          email: input.email,
          displayName: input.displayName,
          passwordHash,
          role: 'member',
          isDemo: false,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          // Accepted trade-off: this 409 tells a caller that the address has an account. The app
          // sends no e-mail, so it cannot give every sign-up the same "check your inbox" answer;
          // the route allows 3 attempts per hour per IP, which bounds the probing.
          throw new ProblemException({
            status: HttpStatus.CONFLICT,
            detail: 'An account with this e-mail address already exists.',
            errors: [{ path: 'email', message: 'email is already registered' }],
          });
        }
        throw error;
      }
    });

    return this.startSession(user, previousToken);
  }

  /** Checks the credentials and starts a session. */
  async login(input: LoginInput, previousToken: string | null): Promise<SignedIn> {
    const user = this.users.findByEmail(input.email);
    const passwordMatches = await this.passwords.verify(
      user?.passwordHash ?? this.requireDummyHash(),
      input.password,
    );
    // Disabled accounts get the same answer, after the same work, as wrong credentials.
    if (!user || !passwordMatches || user.disabledAt !== null) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    return this.startSession(user, previousToken);
  }

  /** Changes the password and ends every other session of the user (the current one stays). */
  async changePassword(
    user: AuthUser,
    change: PasswordChange,
    currentToken: string | null,
  ): Promise<void> {
    if (user.isDemo) {
      throw new ForbiddenException(
        'Demo accounts are shared, so their password cannot be changed.',
      );
    }
    const stored = this.users.findById(user.id);
    const currentMatches =
      stored !== undefined &&
      (await this.passwords.verify(stored.passwordHash, change.currentPassword));
    if (!currentMatches) {
      throw new ProblemException({
        status: HttpStatus.BAD_REQUEST,
        detail: 'The current password is wrong.',
        errors: [{ path: 'currentPassword', message: 'currentPassword is wrong' }],
      });
    }

    const passwordHash = await this.passwords.hash(change.newPassword);
    this.database.transaction((tx) => {
      this.users.update(tx, user.id, { passwordHash });
      // SessionService runs on the same SQLite connection, so this is part of the transaction.
      this.sessions.revokeAllForUser(user.id, currentToken ?? undefined);
    });
  }

  /**
   * Starts a session for `user`. `previousToken` (the caller's current cookie, if any) is revoked
   * first, so signing in as someone else never leaves the old session alive.
   */
  private startSession(user: UserRecord, previousToken: string | null): SignedIn {
    if (previousToken) {
      this.sessions.revoke(previousToken);
    }
    return { user: toAuthUser(user), token: this.sessions.create(user.id) };
  }

  private requireDummyHash(): string {
    if (this.dummyHash === null) {
      throw new Error('AuthService used before application bootstrap');
    }
    return this.dummyHash;
  }
}
