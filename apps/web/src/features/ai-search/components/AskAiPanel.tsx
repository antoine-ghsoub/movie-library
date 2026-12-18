// STUB from the web foundation: the ai-search feature replaces this component's body.
// The props below are a frozen contract: the catalog page already uses them.
import type { ReactElement } from 'react';
import type { CatalogFilters } from '@/features/catalog/filters';

export interface AskAiPanelProps {
  /**
   * The AI turned the sentence into filters. The catalog writes them to the URL (so a shared
   * link never calls the AI again) and shows `explanation`, e.g. "Science fiction from the
   * 1990s, under two hours".
   */
  onFilters: (filters: CatalogFilters, explanation: string) => void;
  /**
   * The AI could not help (busy, rate limited, failed, timed out). The catalog runs a plain
   * text search for `query` and shows `notice`, a short user-facing message saying why.
   */
  onFallback: (query: string, notice: string) => void;
}

/** "Ask AI": a sentence in, catalog filters out. Signed-in users only. */
// Typed through the variable so the stub can ignore its props without an unused parameter.
export const AskAiPanel: (props: AskAiPanelProps) => ReactElement = () => (
  <p className="text-sm text-muted-foreground">Ask AI is coming soon.</p>
);
