import { describe, expect, it } from 'vitest';
import { hasRole } from './auth-user.js';
import { originMatchesHost } from './csrf.guard.js';
import { Semaphore } from '../semaphore.js';
import {
  createPasswordSlots,
  PasswordService,
  PRODUCTION_HASH_OPTIONS,
  ServerBusyException,
} from './password.service.js';

describe('hasRole', () => {
  it.each([
    ['member', 'member', true],
    ['member', 'editor', false],
    ['member', 'admin', false],
    ['editor', 'member', true],
    ['editor', 'editor', true],
    ['editor', 'admin', false],
    ['admin', 'member', true],
    ['admin', 'editor', true],
    ['admin', 'admin', true],
  ] as const)('%s meets minimum %s: %s', (role, minimum, expected) => {
    expect(hasRole(role, minimum)).toBe(expected);
  });
});

describe('originMatchesHost', () => {
  it.each([
    ['http://localhost:4100', 'localhost:4100', true],
    ['http://LOCALHOST:4100', 'localhost:4100', true],
    ['http://203.0.113.7:4100', '203.0.113.7:4100', true],
    ['http://example.com', 'example.com', true],
    ['https://example.com:443', 'example.com', true], // default port is dropped by URL
    ['http://localhost:5173', 'localhost:4100', false],
    ['http://evil.example', 'example.com', false],
    ['http://example.com.evil.test', 'example.com', false],
    ['null', 'example.com', false],
    ['not a url', 'example.com', false],
    ['http://example.com', undefined, false],
  ])('%s vs Host %s: %s', (origin, host, expected) => {
    expect(originMatchesHost(origin, host)).toBe(expected);
  });
});

describe('PasswordService', () => {
  const cheap = { memoryCost: 1024, timeCost: 1, parallelism: 1 };
  const service = new PasswordService(cheap, createPasswordSlots());

  it('hashes with argon2id and the configured cost, and verifies', async () => {
    const digest = await service.hash('correct horse battery');

    expect(digest).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/);
    await expect(service.verify(digest, 'correct horse battery')).resolves.toBe(true);
    await expect(service.verify(digest, 'wrong horse battery')).resolves.toBe(false);
  });

  it('verifies hashes made with other parameters (they are encoded in the hash)', async () => {
    const strong = new PasswordService(PRODUCTION_HASH_OPTIONS, createPasswordSlots());
    const digest = await strong.hash('correct horse battery');

    await expect(service.verify(digest, 'correct horse battery')).resolves.toBe(true);
  });

  it('refuses with a 503 and Retry-After, without hashing, when no slot is free and the line is full', async () => {
    const slots = new Semaphore(1, { maxWaiting: 0 });
    const busy = new PasswordService(cheap, slots);
    let release!: () => void;
    const held = slots.run(() => new Promise<void>((resolve) => (release = resolve)));

    const attempts = [() => busy.hash('pw'), () => busy.verify('$argon2id$not-checked', 'pw')];
    for (const attempt of attempts) {
      const error: unknown = await attempt().catch((rejection: unknown) => rejection);
      expect(error).toBeInstanceOf(ServerBusyException);
      expect(error).toMatchObject({
        retryAfterSeconds: 2,
        message: 'The server is busy. Try again in a moment.',
      });
      expect((error as ServerBusyException).getStatus()).toBe(503);
    }

    release();
    await held;
    await expect(busy.hash('pw')).resolves.toMatch(/^\$argon2id\$/);
  });
});
