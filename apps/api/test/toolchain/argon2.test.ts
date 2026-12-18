// Regression test for the native argon2 binding, using the parameters the auth module will use
// (OWASP minimum for argon2id: 19 MiB memory, 2 iterations, 1 lane).
import { hash, verify } from '@node-rs/argon2';
import { describe, expect, it } from 'vitest';

// The package declares `Algorithm` as an ambient const enum, and its runtime export is an empty
// object. TypeScript rejects `Algorithm.Argon2id` under isolatedModules, and SWC would compile it
// to `undefined`. So the enum value is written out: 2 is Algorithm.Argon2id.
const ARGON2ID = 2;

const options = {
  algorithm: ARGON2ID,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

describe('@node-rs/argon2', () => {
  it('hashes with argon2id and verifies the password', async () => {
    const digest = await hash('correct horse battery staple', options);

    expect(digest).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(verify(digest, 'correct horse battery staple')).resolves.toBe(true);
    await expect(verify(digest, 'wrong password')).resolves.toBe(false);
  });
});
