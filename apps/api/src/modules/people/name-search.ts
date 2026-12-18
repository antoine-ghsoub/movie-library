/**
 * LIKE patterns for the people picker. The user's text is escaped, so `%` and `_` in it match
 * themselves instead of acting as wildcards; queries use `ESCAPE '\'`.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export interface NamePatterns {
  /** The name starts with the text: "den" finds "Denis Villeneuve". */
  prefix: string;
  /** A later word starts with the text: "vill" finds "Denis Villeneuve". */
  wordPrefix: string;
  /** The text appears anywhere: "nis" finds "Denis Villeneuve". */
  anywhere: string;
}

export function namePatterns(text: string): NamePatterns {
  const escaped = escapeLike(text);
  return {
    prefix: `${escaped}%`,
    wordPrefix: `% ${escaped}%`,
    anywhere: `%${escaped}%`,
  };
}
