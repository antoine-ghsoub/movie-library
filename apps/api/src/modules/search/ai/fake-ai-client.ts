import { setTimeout as sleep } from 'node:timers/promises';
import type { MovieFiltersDto } from '../../movies/dto/movie-filters.dto.js';
import type { CatalogContext } from '../interpret/interpretation.js';
import { readQuery, type AiOutput } from '../interpret/prompt.js';
import { interpretRules } from '../interpret/rule-based-interpreter.js';
import {
  AiError,
  type AiClient,
  type AiErrorKind,
  type AiStructuredRequest,
  type AiStructuredResponse,
} from './ai-client.js';

/**
 * Tokens that make FakeAiClient fail on purpose, for tests and UI development. They exist only
 * in the fake; the rule-based fallback ignores hashtags, so the fallback filters stay clean.
 *
 *   #timeout      -> AiError timeout            (notice ai_timeout)
 *   #unavailable  -> AiError unavailable        (notice ai_unavailable)
 *   #busy         -> AiError rate_limited, 30 s (notice ai_busy)
 *   #invalid      -> an answer that is not an object (notice ai_invalid)
 *   #slow         -> answers normally after SLOW_DELAY_MS more (to see the loading state and
 *                    the queue at work)
 */
export const FAKE_FAILURE_TOKENS: Readonly<Record<string, AiErrorKind>> = {
  '#timeout': 'timeout',
  '#unavailable': 'unavailable',
  '#busy': 'rate_limited',
  '#invalid': 'invalid_output',
};
export const FAKE_SLOW_TOKEN = '#slow';
export const SLOW_DELAY_MS = 3000;
const FAKE_RETRY_AFTER_SECONDS = 30;

export interface FakeAiClientOptions {
  /** Delay before every answer, in milliseconds. */
  delayMs: number;
}

/** The rule-based interpretation in the shape the model is asked to answer in. */
export function toAiOutput(filters: MovieFiltersDto, explanation: string): AiOutput {
  return {
    keywords: filters.q ?? '',
    genres: filters.genre ?? [],
    people: [],
    yearFrom: filters.yearFrom ?? null,
    yearTo: filters.yearTo ?? null,
    runtimeMin: filters.runtimeMin ?? null,
    runtimeMax: filters.runtimeMax ?? null,
    minRating: filters.minRating ?? null,
    language: filters.language ?? null,
    sort: filters.sort ?? null,
    explanation,
  };
}

/**
 * Stand-in for the AI endpoint when AI_API_URL is not set outside production. It reads the query
 * back from the prompt, interprets it with the rule-based interpreter and answers with the same
 * envelope as the endpoint, so the whole path (queue, quotas, cache, output validation) runs as
 * in production.
 */
export class FakeAiClient implements AiClient {
  constructor(
    private readonly catalog: () => Pick<CatalogContext, 'currentYear' | 'languages'>,
    private readonly options: FakeAiClientOptions,
  ) {}

  async structured(
    request: AiStructuredRequest,
    signal?: AbortSignal,
  ): Promise<AiStructuredResponse> {
    const startedAt = performance.now();
    const query = readQuery(request.prompt) ?? '';
    const tokens = new Set(query.toLowerCase().split(/\s+/));

    const delayMs = this.options.delayMs + (tokens.has(FAKE_SLOW_TOKEN) ? SLOW_DELAY_MS : 0);
    try {
      await sleep(delayMs, undefined, { signal });
    } catch {
      // Aborted (the application is shutting down), as HttpAiClient reports it.
      throw new AiError('unavailable');
    }

    const failure = Object.entries(FAKE_FAILURE_TOKENS).find(([token]) => tokens.has(token))?.[1];
    const durationMs = Math.round(performance.now() - startedAt);
    if (failure === 'invalid_output') {
      return { structured: 'not an interpretation', durationMs, model: 'fake' };
    }
    if (failure) {
      throw new AiError(failure, {
        retryAfterSeconds: failure === 'rate_limited' ? FAKE_RETRY_AFTER_SECONDS : undefined,
      });
    }

    const { filters, explanation } = interpretRules(query, this.catalog());
    return { structured: toAiOutput(filters, explanation), durationMs, model: 'fake' };
  }
}
