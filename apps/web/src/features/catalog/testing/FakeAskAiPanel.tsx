// Test-only stand-in for the Ask AI panel (owned by the ai-search feature): one button per
// outcome, each calling the frozen AskAiPanelProps callbacks the way the real panel would.
import type { AskAiPanelProps } from '@/features/ai-search';

export function FakeAskAiPanel({ onFilters, onFallback }: AskAiPanelProps) {
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          onFilters(
            { q: '', genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
            'Science fiction from 1990 to 1999, at most 120 minutes.',
          )
        }
      >
        AI answers with filters
      </button>
      <button type="button" onClick={() => onFallback('space opera', 'ai_timeout')}>
        AI times out
      </button>
      <button type="button" onClick={() => onFallback('space opera', 'rate_limited', 90)}>
        AI rate limited
      </button>
    </div>
  );
}
