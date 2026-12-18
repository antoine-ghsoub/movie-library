/** The API's limit for a review body, in characters as counted by countReviewCharacters. */
export const MAX_REVIEW_LENGTH = 4000;

/**
 * Characters as the API counts them: Unicode code points of the trimmed text (the server trims
 * before it checks the length). An emoji such as 😀 is one character, although `.length` says 2;
 * ❤️ is two (a heart and a variation selector), as the server and SQLite count it.
 */
export function countReviewCharacters(text: string): number {
  return [...text.trim()].length;
}

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

/** "Dec 18, 2026" for an API timestamp, in the reader's time zone. */
export function formatReviewDate(isoTimestamp: string): string {
  return dateFormat.format(new Date(isoTimestamp));
}
