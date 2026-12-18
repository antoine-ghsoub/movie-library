/** A control character other than the newline (C0, DEL and C1 ranges). */
const CONTROL_EXCEPT_NEWLINE = /(?!\n)\p{Cc}/gu;

/** A line break followed by three or more blank (empty or whitespace-only) lines. */
const THREE_OR_MORE_BLANK_LINES = /\n(?:[^\S\n]*\n){3,}/g;

/**
 * Cleans the text of a review before it is validated and stored.
 *
 * Bodies are plain text, and the front end renders them as text, so nothing here escapes or strips
 * HTML or Markdown: `<b>` and `**` are kept as typed. The function only removes what no reader can
 * see and what makes a review needlessly long:
 *
 * - line breaks become `\n` (Windows `\r\n` and lone `\r` included);
 * - a tab becomes a space, so that words separated by one stay apart;
 * - every other control character is removed (NUL, ESC, BEL...);
 * - more than two consecutive blank lines collapse to two;
 * - surrounding whitespace is trimmed.
 */
export function normaliseReviewBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(CONTROL_EXCEPT_NEWLINE, '')
    .replace(THREE_OR_MORE_BLANK_LINES, '\n\n\n')
    .trim();
}
