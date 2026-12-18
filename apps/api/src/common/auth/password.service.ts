import { Inject, Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { Semaphore } from '../semaphore.js';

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

/** OWASP minimum for argon2id: 19 MiB, 2 iterations, 1 lane. */
export const PRODUCTION_HASH_OPTIONS: PasswordHashOptions = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

/** At most two hashes at once: 2 x 19 MiB is affordable in a 512 MB container, a burst is not. */
const MAX_CONCURRENT_HASHES = 2;

@Injectable()
export class PasswordService {
  private readonly slots = new Semaphore(MAX_CONCURRENT_HASHES);

  constructor(@Inject(PASSWORD_HASH_OPTIONS) private readonly options: PasswordHashOptions) {}

  /** Hashes a password into a self-describing PHC string (`$argon2id$v=19$m=...`). */
  hash(password: string): Promise<string> {
    return this.slots.run(() => hash(password, { algorithm: ARGON2ID, ...this.options }));
  }

  /** Checks a password against a stored hash. The cost parameters are read from the hash. */
  verify(passwordHash: string, password: string): Promise<boolean> {
    return this.slots.run(() => verify(passwordHash, password));
  }
}
