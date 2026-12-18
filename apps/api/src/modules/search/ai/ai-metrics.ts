import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../config/app-config.js';
import { AI_ERROR_KINDS, type AiErrorKind } from './ai-client.js';
import { aiMode, type AiMode } from './ai-mode.js';

/** AI search counters since the process started, for the admin runtime page. */
export interface AiMetricsSnapshot {
  mode: AiMode;
  /** Calls made to the AI client (successful or not). */
  calls: number;
  /** Calls that produced a usable interpretation. */
  successes: number;
  /** Failed calls, by kind (all kinds present, zero when none). */
  failuresByKind: Record<AiErrorKind, number>;
  /** Answers served from the cache, or by sharing an identical call already in flight. */
  cacheHits: number;
  /** Answers served with `source: 'fallback'`, for any reason (disabled, busy, failure). */
  fallbacks: number;
  /** When the last call started (ISO 8601), or null. */
  lastCallAt: string | null;
  /** How long the last call took, or null. */
  lastDurationMs: number | null;
}

/** In-memory counters of AI search. Exported by SearchModule. */
@Injectable()
export class AiMetrics {
  private readonly mode: AiMode;
  private calls = 0;
  private successes = 0;
  private readonly failuresByKind = Object.fromEntries(
    AI_ERROR_KINDS.map((kind) => [kind, 0]),
  ) as Record<AiErrorKind, number>;
  private cacheHits = 0;
  private fallbacks = 0;
  private lastCallAt: number | null = null;
  private lastDurationMs: number | null = null;
  private queueGauge: () => number = () => 0;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.mode = aiMode(config);
  }

  recordCall(at: number): void {
    this.calls++;
    this.lastCallAt = at;
  }

  recordSuccess(durationMs: number): void {
    this.successes++;
    this.lastDurationMs = durationMs;
  }

  recordFailure(kind: AiErrorKind, durationMs: number): void {
    this.failuresByKind[kind]++;
    this.lastDurationMs = durationMs;
  }

  recordCacheHit(): void {
    this.cacheHits++;
  }

  recordFallback(): void {
    this.fallbacks++;
  }

  /** Lets the owner of the request queue report how many requests are waiting. */
  observeQueue(gauge: () => number): void {
    this.queueGauge = gauge;
  }

  /** Requests waiting for the single AI slot right now. */
  queued(): number {
    return this.queueGauge();
  }

  snapshot(): AiMetricsSnapshot {
    return {
      mode: this.mode,
      calls: this.calls,
      successes: this.successes,
      failuresByKind: { ...this.failuresByKind },
      cacheHits: this.cacheHits,
      fallbacks: this.fallbacks,
      lastCallAt: this.lastCallAt === null ? null : new Date(this.lastCallAt).toISOString(),
      lastDurationMs: this.lastDurationMs,
    };
  }
}
