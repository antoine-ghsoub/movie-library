import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { AI_CLIENT, AiError, type AiClient, type AiErrorKind } from './ai/ai-client.js';
import { AiMetrics } from './ai/ai-metrics.js';
import { CatalogFacts } from './catalog-facts.js';
import type { AiNotice, InterpretResultDto } from './dto/interpret.dto.js';
import { normaliseAiOutput, type PersonMatch } from './interpret/normalise-ai-output.js';
import { normaliseQuery, type CatalogContext } from './interpret/interpretation.js';
import { buildAiRequest } from './interpret/prompt.js';
import { interpretRules } from './interpret/rule-based-interpreter.js';
import { Clock } from './limits/clock.js';
import { InflightRequests, LruCache } from './limits/lru-cache.js';
import { QueueRejectedError, SerialQueue } from './limits/serial-queue.js';
import { SlidingWindowLimiter } from './limits/sliding-window.js';
import { SearchRepository } from './search.repository.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Calls to the AI endpoint from this server, below the key's own 10 a minute and 300 a day. */
const GLOBAL_LIMITS = [
  { limit: 6, windowMs: MINUTE },
  { limit: 250, windowMs: DAY },
];
const GLOBAL_KEY = 'global';
/** Calls on behalf of one user (of a demo account: of one user at one address). */
const USER_LIMITS = [
  { limit: 3, windowMs: MINUTE },
  { limit: 20, windowMs: DAY },
];
/**
 * Calls from one client address, whatever the account: registering more accounts from one place
 * does not buy more AI calls.
 */
const ADDRESS_LIMITS = [
  { limit: 3, windowMs: MINUTE },
  { limit: 20, windowMs: DAY },
];
/** The key allows one request at a time; a call takes about 10 s, so the line stays short. */
export const QUEUE_OPTIONS = { maxWaiting: 3, maxWaitMs: 10_000 };
const CACHE_OPTIONS = { maxEntries: 200, ttlMs: DAY };
/** How long to stop calling after an upstream 429 that came without Retry-After. */
const DEFAULT_PAUSE_SECONDS = 60;

const NOTICE_BY_ERROR: Record<AiErrorKind, AiNotice> = {
  timeout: 'ai_timeout',
  unavailable: 'ai_unavailable',
  unauthorized: 'ai_unavailable',
  bad_request: 'ai_unavailable',
  rate_limited: 'ai_busy',
  invalid_output: 'ai_invalid',
};

/** Who is asking, as far as the quotas are concerned. */
export interface AiCaller {
  userId: number;
  isDemo: boolean;
  /** The client's address, as clientAddressKey() groups it. */
  addressKey: string;
}

/**
 * Result of `interpret`: an answer (with a Retry-After hint when the AI was busy), or `limited`
 * when the caller is over their own quota (the controller answers 429).
 */
export type InterpretOutcome =
  | { kind: 'answer'; result: InterpretResultDto; retryAfterSeconds?: number }
  | { kind: 'limited'; retryAfterSeconds: number };

/** One attempt at asking the AI. Identical concurrent queries share the same attempt. */
type Attempt =
  | { ok: true; result: InterpretResultDto }
  | { ok: false; notice: AiNotice; retryAfterSeconds?: number };

function toSeconds(ms: number): number {
  return Math.max(1, Math.ceil(ms / 1000));
}

/**
 * The key of the caller's per-user quota. A demo account is shared by every visitor (its password
 * is public), so its quota is kept per address: one visitor cannot use it up for all the others.
 */
function userBudgetKey(caller: AiCaller): string {
  return caller.isDemo ? `demo:${caller.userId}:${caller.addressKey}` : String(caller.userId);
}

/**
 * Natural-language search: a sentence becomes catalog filters.
 *
 * The AI is an enhancement, never a dependency: every failure answers with the rule-based
 * interpretation and a notice saying why. In order, a query is answered:
 *
 * 1. by the rule-based interpreter when AI is disabled (`ai_disabled`);
 * 2. from the cache (successful AI answers, 24 h), or by joining an identical call in flight;
 * 3. with 429 when the user, or the client address across all its accounts, is over 3 a minute
 *    or 20 a day (the only error a caller can get);
 * 4. with `ai_busy` when the server-wide quota (6 a minute, 250 a day) is spent, the endpoint
 *    asked us to back off, the waiting line is full or the wait for the slot exceeds 10 s;
 * 5. by the AI, one call at a time; a failed call falls back with a notice for its kind.
 *
 * Only calls that produced an AI answer count against the user's and the address's quotas; every
 * call made counts against the server-wide one, because the endpoint counts it too.
 */
@Injectable()
export class SearchService implements OnModuleDestroy {
  private readonly logger = new Logger('AiSearch');
  private readonly cache = new LruCache<InterpretResultDto>(CACHE_OPTIONS);
  private readonly inflight = new InflightRequests<Attempt>();
  private readonly queue = new SerialQueue(QUEUE_OPTIONS);
  private readonly globalBudget = new SlidingWindowLimiter(GLOBAL_LIMITS);
  private readonly userBudget = new SlidingWindowLimiter(USER_LIMITS);
  private readonly addressBudget = new SlidingWindowLimiter(ADDRESS_LIMITS);
  /** After an upstream 429, no call is made before this time (unix ms). */
  private pausedUntil = 0;
  private badKeyReported = false;

  constructor(
    @Inject(AI_CLIENT) private readonly client: AiClient | null,
    private readonly catalog: CatalogFacts,
    private readonly repository: SearchRepository,
    private readonly metrics: AiMetrics,
    private readonly clock: Clock,
  ) {
    metrics.observeQueue(() => this.queue.waitingCount);
  }

  async interpret(query: string, caller: AiCaller): Promise<InterpretOutcome> {
    const now = this.clock.now();
    const context = this.catalog.get(now);
    const client = this.client;
    if (!client) {
      return this.answer(query, context, { ok: false, notice: 'ai_disabled' }, false);
    }

    const key = normaliseQuery(query);
    const cached = this.cache.get(key, now);
    if (cached) {
      this.metrics.recordCacheHit();
      return { kind: 'answer', result: cached };
    }
    const inFlight = this.inflight.get(key);
    if (inFlight) {
      return this.answer(query, context, await inFlight, true);
    }

    const userKey = userBudgetKey(caller);
    const { addressKey } = caller;
    const wait = Math.max(
      this.userBudget.waitTime(userKey, now),
      this.addressBudget.waitTime(addressKey, now),
    );
    if (wait > 0) {
      return { kind: 'limited', retryAfterSeconds: toSeconds(wait) };
    }
    // Counted before the call, so that one caller's parallel requests see each other.
    this.userBudget.record(userKey, now);
    this.addressBudget.record(addressKey, now);
    const attempt = await this.inflight.run(key, () => this.ask(client, query, context));
    if (attempt.ok) {
      this.cache.set(key, attempt.result, this.clock.now());
    } else {
      this.userBudget.refund(userKey, now);
      this.addressBudget.refund(addressKey, now);
    }
    return this.answer(query, context, attempt, false);
  }

  /** Graceful shutdown: aborts the call in progress and turns waiting queries away. */
  onModuleDestroy(): void {
    this.queue.close();
  }

  /**
   * Forgets the cached answers and catalog facts. Call it once the catalog has been replaced (the
   * demo reset re-creates every person under a new id): a cached `person` filter would point at
   * a row that no longer exists for up to 24 hours. A call in flight is not affected: it looks
   * people up only once the AI has answered, so after the replacement.
   */
  forgetCatalogAnswers(): void {
    this.cache.clear();
    this.catalog.invalidate();
  }

  private answer(
    query: string,
    context: CatalogContext,
    attempt: Attempt,
    shared: boolean,
  ): InterpretOutcome {
    if (attempt.ok) {
      if (shared) {
        this.metrics.recordCacheHit();
      }
      return { kind: 'answer', result: attempt.result };
    }
    this.metrics.recordFallback();
    const { filters, explanation } = interpretRules(query, context);
    return {
      kind: 'answer',
      result: { filters, explanation, source: 'fallback', notice: attempt.notice },
      retryAfterSeconds: attempt.retryAfterSeconds,
    };
  }

  private async ask(client: AiClient, query: string, context: CatalogContext): Promise<Attempt> {
    const busy = this.busy(this.clock.now());
    if (busy) {
      return busy;
    }
    try {
      return await this.queue.run((signal) => this.call(client, query, context, signal));
    } catch (error) {
      if (error instanceof QueueRejectedError) {
        // `closed` means the application is shutting down.
        if (error.reason === 'closed') {
          return { ok: false, notice: 'ai_unavailable' };
        }
        // Full, or too slow: within one wait bound the calls ahead of it are done or given up.
        return {
          ok: false,
          notice: 'ai_busy',
          retryAfterSeconds: toSeconds(QUEUE_OPTIONS.maxWaitMs),
        };
      }
      throw error;
    }
  }

  /** An `ai_busy` attempt while the endpoint asked us to wait or our quota is spent. */
  private busy(now: number): Attempt | null {
    const wait = Math.max(this.pausedUntil - now, this.globalBudget.waitTime(GLOBAL_KEY, now));
    return wait > 0 ? { ok: false, notice: 'ai_busy', retryAfterSeconds: toSeconds(wait) } : null;
  }

  /** One call to the AI, run in the queue's only slot. */
  private async call(
    client: AiClient,
    query: string,
    context: CatalogContext,
    signal: AbortSignal,
  ): Promise<Attempt> {
    const now = this.clock.now();
    // Time has passed in the line: check again, now that this call holds the slot.
    const busy = this.busy(now);
    if (busy) {
      return busy;
    }
    this.globalBudget.record(GLOBAL_KEY, now);
    this.metrics.recordCall(now);

    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    try {
      const response = await client.structured(buildAiRequest(query, context), signal);
      const interpretation = normaliseAiOutput(response.structured, {
        ...context,
        findPerson: (name) => this.findPerson(name),
      });
      if (!interpretation) {
        throw new AiError('invalid_output');
      }
      this.metrics.recordSuccess(elapsed());
      return { ok: true, result: { ...interpretation, source: 'ai', notice: null } };
    } catch (error) {
      const failure = error instanceof AiError ? error : this.unexpected(error);
      this.metrics.recordFailure(failure.kind, elapsed());
      return this.failed(failure);
    }
  }

  private failed(failure: AiError): Attempt {
    if (failure.kind === 'unauthorized' && !this.badKeyReported) {
      // Once per process: a wrong key does not fix itself, and the operator must notice it.
      this.badKeyReported = true;
      this.logger.error(
        'The AI endpoint rejected the API key; AI search answers with the plain fallback. ' +
          'Check AI_API_KEY.',
      );
    }
    if (failure.kind === 'rate_limited') {
      const pauseMs = (failure.retryAfterSeconds ?? DEFAULT_PAUSE_SECONDS) * 1000;
      this.pausedUntil = Math.max(this.pausedUntil, this.clock.now() + pauseMs);
      return { ok: false, notice: 'ai_busy', retryAfterSeconds: toSeconds(pauseMs) };
    }
    return { ok: false, notice: NOTICE_BY_ERROR[failure.kind] };
  }

  /** A bug or a database error while handling the answer: still a fallback, but logged. */
  private unexpected(error: unknown): AiError {
    this.logger.error(
      'AI search failed unexpectedly',
      error instanceof Error ? error.stack : String(error),
    );
    return new AiError('unavailable');
  }

  private findPerson(name: string): PersonMatch | null {
    const matches = this.repository.findPeopleByName(name, 2);
    return matches.length === 1 ? matches[0]! : null;
  }
}
