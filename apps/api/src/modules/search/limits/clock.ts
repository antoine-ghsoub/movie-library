import { Injectable } from '@nestjs/common';

/**
 * The time source of the AI search quotas and caches. Injected, so integration tests can move
 * time forward (`vi.spyOn(app.get(Clock), 'now')`) instead of faking timers globally.
 */
@Injectable()
export class Clock {
  /** Unix milliseconds. */
  now(): number {
    return Date.now();
  }
}
