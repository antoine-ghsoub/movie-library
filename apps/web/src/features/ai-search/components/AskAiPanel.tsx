// STUB from the web foundation: the ai-search feature replaces this component's body.
// The props below are a frozen contract: the catalog page already uses them.
import type { ReactElement } from 'react';
import type { AiNotice } from '@/api/types';
import type { CatalogFilters } from '@/features/catalog/filters';

/**
 * Why the AI did not produce the filters: the API's fallback notice (POST /search/interpret
 * answered `source: 'fallback'`), or `rate_limited` when it answered 429 because this user asked
 * too often.
 */
export type AskAiNotice = AiNotice | 'rate_limited';

export interface AskAiPanelProps {
  /**
   * The AI turned the sentence into filters (already validated: build them with
   * `fromMovieFilters(result.filters)`). The catalog writes them to the URL, so a shared link
   * never calls the AI again, and shows `explanation`, e.g. "Science fiction from the 1990s,
   * under two hours".
   */
  onFilters: (filters: CatalogFilters, explanation: string) => void;
  /**
   * The AI could not help. The catalog runs a plain text search for `query` and shows a short
   * message for `notice`. `retryAfterSeconds` comes with `rate_limited` (the Retry-After header).
   */
  onFallback: (query: string, notice: AskAiNotice, retryAfterSeconds?: number) => void;
}

/**
 * "Ask AI": a sentence in, catalog filters out. Render it only for signed-in users and when
 * `useMeta().aiEnabled` is true.
 */
// Typed through the variable so the stub can ignore its props without an unused parameter.
export const AskAiPanel: (props: AskAiPanelProps) => ReactElement = () => (
  <p className="text-sm text-muted-foreground">Ask AI is coming soon.</p>
);
