import { api, unwrap } from '@/api/client';
import { isApiError } from '@/api/error';
import { describeApiError } from '@/api/problem';
import type { AiNotice, InterpretResult } from '@/api/types';
import {
  countActiveFilters,
  fromMovieFilters,
  type CatalogFilters,
} from '@/features/catalog/filters';

/** The API's limit on the sentence (InterpretRequestDto.query: `@Trim() @Length(1, 300)`). */
export const QUERY_MAX_LENGTH = 300;

/**
 * Stop waiting after this long. The server gives the model 60 s and answers with a fallback by
 * about 70 s, so this only ends a request whose answer is lost on the way.
 */
export const CLIENT_TIMEOUT_MS = 80_000;

/** Wait this long after a 429 that carries no Retry-After (the per-user limit is per minute). */
export const DEFAULT_RETRY_AFTER_SECONDS = 60;

/** Why the AI did not produce the filters; see AskAiPanelProps. */
export type AskAiNotice = AiNotice | 'rate_limited';

/** What the panel does with one finished request. */
export type InterpretOutcome =
  /** Apply these filters (from the AI, or from the rule-based fallback with `notice`). */
  | { kind: 'filters'; filters: CatalogFilters; explanation: string; notice: AiNotice | null }
  /** The AI could not help: the catalog runs a plain text search for the sentence. */
  | { kind: 'fallback'; notice: AskAiNotice; retryAfterSeconds?: number }
  /** Nothing to apply; show this message (a 400, 403 and similar). */
  | { kind: 'error'; message: string };

/** POST /search/interpret. Errors are ApiErrors; a cancelled request throws its AbortError. */
export function interpretQuery(query: string, signal: AbortSignal): Promise<InterpretResult> {
  return unwrap(api.POST('/api/v1/search/interpret', { body: { query }, signal }));
}

/**
 * How an answer becomes an outcome. The API answers 200 to every AI failure, with
 * `source: 'fallback'` and a `notice`; only the caller's own rate limit is a 429.
 *
 * - 200, `source: 'ai'`: apply the filters with the explanation.
 * - 200, `source: 'fallback'`, with real filters (a genre, a year range...): the rule-based
 *   interpreter understood something, so apply them too, and show the notice in the panel.
 * - 200, `source: 'fallback'` with nothing but search text: a plain text search; the catalog
 *   runs it and explains the notice.
 * - 429: fallback `rate_limited`, with the Retry-After seconds when the server sent them.
 * - no answer at all (status 0) or a 5xx: fallback `ai_unavailable`.
 * - any other error: a message in the panel, nothing applied.
 */
export function toOutcome(result: InterpretResult): InterpretOutcome {
  const filters = fromMovieFilters(result.filters);
  if (result.source === 'ai') {
    return { kind: 'filters', filters, explanation: result.explanation, notice: null };
  }
  // The contract types the notice as nullable; a fallback always sends one in practice.
  const notice = result.notice ?? 'ai_unavailable';
  if (countActiveFilters(filters) > 0) {
    return { kind: 'filters', filters, explanation: result.explanation, notice };
  }
  return { kind: 'fallback', notice };
}

export function errorToOutcome(error: unknown): InterpretOutcome {
  if (isApiError(error)) {
    if (error.status === 429) {
      return {
        kind: 'fallback',
        notice: 'rate_limited',
        ...(error.retryAfterSeconds !== null && { retryAfterSeconds: error.retryAfterSeconds }),
      };
    }
    if (error.status === 0 || error.status >= 500) {
      return { kind: 'fallback', notice: 'ai_unavailable' };
    }
  }
  return { kind: 'error', message: describeApiError(error) };
}

/** Why the AI could not help, in plain words, as the start of a sentence. */
const NOTICE_REASONS: Record<AskAiNotice, string> = {
  ai_timeout: 'The AI took too long to answer',
  ai_unavailable: 'The AI service could not be reached',
  ai_busy: 'The AI service is busy right now',
  ai_invalid: 'The AI gave an answer that could not be used',
  ai_disabled: 'AI search is switched off on this server',
  rate_limited: 'You have asked the AI several times in a short while',
};

/**
 * A sentence for a notice, for the panel and for the catalog's fallback message:
 * "The AI service is busy right now, so this is a plain text search instead."
 */
export function describeAiNotice(
  notice: AskAiNotice,
  outcome: 'filters' | 'text-search' = 'text-search',
): string {
  const instead =
    outcome === 'filters'
      ? 'so these filters come from a simpler, rule-based reading of your sentence.'
      : 'so this is a plain text search instead.';
  return `${NOTICE_REASONS[notice]}, ${instead}`;
}

/** "1 minute", "45 seconds": for the rate-limit countdown. */
export function formatSeconds(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;
    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  }
  return seconds === 1 ? '1 second' : `${seconds} seconds`;
}
