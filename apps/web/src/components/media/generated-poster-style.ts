/**
 * Deterministic look for a generated poster: the same title always gets the same colours and
 * pattern, on every device and every visit. Each duotone pair has at least 6:1 contrast.
 */
export const POSTER_PALETTES = [
  { name: 'oxblood', background: '#5b1a20', foreground: '#f4dcc2' },
  { name: 'teal', background: '#0f3a3e', foreground: '#f2b544' },
  { name: 'indigo', background: '#232a5e', foreground: '#f7c6a3' },
  { name: 'forest', background: '#1d3a2a', foreground: '#e9d9a6' },
  { name: 'plum', background: '#3c1f46', foreground: '#eac26c' },
  { name: 'rust', background: '#7a2f14', foreground: '#f6ead5' },
  { name: 'slate', background: '#1f2b38', foreground: '#f2906f' },
  { name: 'olive', background: '#3a391b', foreground: '#eee0b9' },
] as const;

export const POSTER_PATTERNS = ['rays', 'rings', 'stripes'] as const;

export type PosterPalette = (typeof POSTER_PALETTES)[number];
export type PosterPattern = (typeof POSTER_PATTERNS)[number];

/** 32-bit FNV-1a hash: small, fast and stable across browsers. Not for security. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function pickPosterStyle(title: string): { palette: PosterPalette; pattern: PosterPattern } {
  const hash = hashString(title.trim().toLowerCase());
  const palette = POSTER_PALETTES[hash % POSTER_PALETTES.length] ?? POSTER_PALETTES[0];
  // Use other bits of the hash for the pattern, so it does not always follow the colour.
  const pattern =
    POSTER_PATTERNS[Math.floor(hash / POSTER_PALETTES.length) % POSTER_PATTERNS.length] ?? 'rays';
  return { palette, pattern };
}

/** A faint pattern painted in the poster's foreground colour (`currentColor`). */
export const PATTERN_BACKGROUNDS: Record<PosterPattern, string> = {
  // A projector beam fanning up from below the frame.
  rays: 'repeating-conic-gradient(from 0deg at 50% 118%, currentColor 0deg 3deg, transparent 3deg 11deg)',
  // Ripples spreading from the lower edge.
  rings:
    'repeating-radial-gradient(circle at 50% 115%, currentColor 0 0.7%, transparent 0.7% 5.5%)',
  // Diagonal print-shop hatching.
  stripes: 'repeating-linear-gradient(135deg, currentColor 0 1.5px, transparent 1.5px 11px)',
};
