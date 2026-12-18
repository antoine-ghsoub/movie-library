import type { AskAiNotice } from '@/features/ai-search';

/** "30 seconds", "1 minute", "2 minutes" (rounded up). */
export function formatWait(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? '1 second' : `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/**
 * What the catalog says when Ask AI could not help and a plain text search ran instead: why,
 * in plain words, and what the results are.
 */
export function describeAiFallback(
  query: string,
  notice: AskAiNotice,
  retryAfterSeconds?: number,
): string {
  const results = query
    ? `Showing plain search results for “${query}” instead.`
    : 'Showing the whole catalog instead.';
  const wait = retryAfterSeconds !== undefined && retryAfterSeconds > 0;

  switch (notice) {
    case 'ai_timeout':
      return `The AI took too long to answer. ${results}`;
    case 'ai_unavailable':
      return `The AI helper could not be reached. ${results}`;
    case 'ai_busy':
      return `The AI helper is busy. ${results} Try again ${
        wait ? `in ${formatWait(retryAfterSeconds)}` : 'in a minute'
      }.`;
    case 'ai_invalid':
      return `The AI could not turn that into filters. ${results}`;
    case 'ai_disabled':
      return `The AI helper is switched off. ${results}`;
    case 'rate_limited':
      return `You have asked the AI several times in a short while. ${results} You can ask again ${
        wait ? `in ${formatWait(retryAfterSeconds)}` : 'later'
      }.`;
  }
}
