import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { ProblemException } from '../http/problem.exception.js';
import { Semaphore, SemaphoreFullError } from '../semaphore.js';

// `Algorithm` from @node-rs/argon2 is an ambient const enum whose runtime value is `{}`, so it
// cannot be used under isolatedModules. 2 is Algorithm.Argon2id.
const ARGON2ID = 2;

export interface PasswordHashOptions {
  /** Memory in KiB. */
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

/** Injection token for the cost parameters. Tests override it with a cheap preset. */
export const PASSWORD_HASH_OPTIONS = Symbol('PASSWORD_HASH_OPTIONS');

/** Injection token for the Semaphore every hash and verify runs in (see createPasswordSlots). */
export const PASSWORD_HASH_SLOTS = Symbol('PASSWORD_HASH_SLOTS');

/** OWASP minimum for argon2id: 19 MiB, 2 iterations, 1 lane. */
export const PRODUCTION_HASH_OPTIONS: PasswordHashOptions = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

/** At most two hashes at once: 2 x 19 MiB is affordable in a 512 MB container, a burst is not. */
const MAX_CONCURRENT_HASHES = 2;
/**
 * At most 16 more wait for a slot: about 0.4 s of work at ~50 ms a hash. Beyond that the server is
 * being flooded, and a request is refused at once rather than queued behind work whose clients
 * may long have given up.
 */
const MAX_WAITING_HASHES = 16;

export const SERVER_BUSY_DETAIL = 'The server is busy. Try again in a moment.';
const SERVER_BUSY_RETRY_AFTER_SECONDS = 2;

export function createPasswordSlots(): Semaphore {
  return new Semaphore(MAX_CONCURRENT_HASHES, { maxWaiting: MAX_WAITING_HASHES });
}

/** The waiting line for password hashing is full: a 503 problem with Retry-After. */
export class ServerBusyException extends ProblemException {
  constructor() {
    super({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      detail: SERVER_BUSY_DETAIL,
      retryAfterSeconds: SERVER_BUSY_RETRY_AFTER_SECONDS,
    });
  }
}

@Injectable()
export class PasswordService {
  constructor(
    @Inject(PASSWORD_HASH_OPTIONS) private readonly options: PasswordHashOptions,
    @Inject(PASSWORD_HASH_SLOTS) private readonly slots: Semaphore,
  ) {}

  /**
   * Hashes a password into a self-describing PHC string (`$argon2id$v=19$m=...`).
   * Throws ServerBusyException when too many hashes are already waiting.
   */
  hash(password: string): Promise<string> {
    return this.inSlot(() => hash(password, { algorithm: ARGON2ID, ...this.options }));
  }

  /**
   * Checks a password against a stored hash. The cost parameters are read from the hash.
   * Throws ServerBusyException when too many hashes are already waiting.
   */
  verify(passwordHash: string, password: string): Promise<boolean> {
    return this.inSlot(() => verify(passwordHash, password));
  }

  private async inSlot<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await this.slots.run(task);
    } catch (error) {
      if (error instanceof SemaphoreFullError) {
        throw new ServerBusyException();
      }
      throw error;
    }
  }
}
