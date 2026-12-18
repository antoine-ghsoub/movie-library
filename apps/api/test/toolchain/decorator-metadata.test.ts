// Regression test for the test toolchain: NestJS resolves constructor dependencies from the
// `design:paramtypes` metadata that the compiler emits. If the Vitest transform stops emitting
// it (for example SWC is removed from vitest.config.ts), this test fails.
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

@Injectable()
class Clock {
  now(): number {
    return 42;
  }
}

@Injectable()
class Greeter {
  constructor(readonly clock: Clock) {}
}

describe('decorator metadata under Vitest', () => {
  it('emits constructor parameter types', () => {
    expect(Reflect.getMetadata('design:paramtypes', Greeter)).toEqual([Clock]);
  });

  it('lets Nest inject a dependency by its class without @Inject()', async () => {
    const moduleRef = await Test.createTestingModule({ providers: [Clock, Greeter] }).compile();

    const greeter = moduleRef.get(Greeter);

    expect(greeter.clock).toBeInstanceOf(Clock);
    expect(greeter.clock.now()).toBe(42);
  });
});
