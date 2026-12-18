/**
 * Turns user text into a safe FTS5 MATCH expression.
 *
 * FTS5 has its own query language (quotes, `*`, `^`, `:` column filters, parentheses, AND, OR,
 * NOT, NEAR). Passing user text straight to MATCH would let a search box throw syntax errors or
 * build expensive queries. Instead:
 *
 * 1. normalise to NFKC (full-width letters and ligatures become plain letters);
 * 2. keep only runs of letters, digits and combining marks: the same characters the unicode61
 *    tokenizer keeps, so every operator character disappears;
 * 3. wrap every token in double quotes, so words like NEAR or OR are matched literally;
 * 4. add `*` to the last token, so the word being typed matches as a prefix.
 *
 * Tokens are implicitly ANDed. Returns null when nothing searchable is left: callers then apply
 * no text filter at all.
 *
 *   toFtsQuery('Blade runn')        -> '"Blade" "runn"*'
 *   toFtsQuery('"); DROP TABLE x')  -> '"DROP" "TABLE" "x"*'
 *   toFtsQuery('***')               -> null
 */
const MAX_INPUT_LENGTH = 200;
const MAX_TOKENS = 8;
const TOKEN = /[\p{L}\p{N}\p{M}]+/gu;

export function toFtsQuery(input: string): string | null {
  const text = input.normalize('NFKC').slice(0, MAX_INPUT_LENGTH);
  const tokens = (text.match(TOKEN) ?? []).slice(0, MAX_TOKENS);
  if (tokens.length === 0) {
    return null;
  }
  return tokens
    .map((token, index) => (index === tokens.length - 1 ? `"${token}"*` : `"${token}"`))
    .join(' ');
}
