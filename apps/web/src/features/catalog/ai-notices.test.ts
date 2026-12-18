import { describe, expect, it } from 'vitest';
import { describeAiFallback, formatWait } from '@/features/catalog/ai-notices';

describe('formatWait', () => {
  it.each([
    [1, '1 second'],
    [45, '45 seconds'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [600, '10 minutes'],
  ])('says %i seconds as "%s"', (seconds, expected) => {
    expect(formatWait(seconds)).toBe(expected);
  });
});

describe('describeAiFallback', () => {
  const results = 'Showing plain search results for “heist films” instead.';

  it.each([
    ['ai_timeout', `The AI took too long to answer. ${results}`],
    ['ai_unavailable', `The AI helper could not be reached. ${results}`],
    ['ai_busy', `The AI helper is busy. ${results} Try again in a minute.`],
    ['ai_invalid', `The AI could not turn that into filters. ${results}`],
    ['ai_disabled', `The AI helper is switched off. ${results}`],
    [
      'rate_limited',
      `You have asked the AI several times in a short while. ${results} You can ask again later.`,
    ],
  ] as const)('explains %s in plain words', (notice, expected) => {
    expect(describeAiFallback('heist films', notice)).toBe(expected);
  });

  it('includes the wait when the server sent one', () => {
    expect(describeAiFallback('heist films', 'rate_limited', 30)).toMatch(
      /You can ask again in 30 seconds\.$/,
    );
    expect(describeAiFallback('heist films', 'ai_busy', 120)).toMatch(/Try again in 2 minutes\.$/);
  });

  it('says what is shown when there was no text to search for', () => {
    expect(describeAiFallback('', 'ai_invalid')).toBe(
      'The AI could not turn that into filters. Showing the whole catalog instead.',
    );
  });
});
