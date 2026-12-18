/**
 * The start of `text`, at most `maxLength` characters (code points, so an emoji is never cut in
 * half), ending at a word boundary when one is near, followed by "…". Text that already fits is
 * returned unchanged.
 */
export function excerpt(text: string, maxLength: number): string {
  const characters = [...text];
  if (characters.length <= maxLength) return text;

  const cut = characters.slice(0, maxLength).join('');
  const lastSpace = cut.search(/\s\S*$/);
  // Back up to the last space unless that would drop much of the excerpt (one long word).
  const start = lastSpace > cut.length * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${start.trimEnd()}…`;
}
