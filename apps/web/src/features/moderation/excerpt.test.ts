import { describe, expect, it } from 'vitest';
import { excerpt } from './excerpt';

describe('excerpt', () => {
  it('returns text that fits unchanged', () => {
    expect(excerpt('Short and sweet.', 20)).toBe('Short and sweet.');
  });

  it('ends at the last word boundary, with an ellipsis', () => {
    expect(excerpt('The quick brown fox jumps over the lazy dog', 20)).toBe('The quick brown fox…');
  });

  it('cuts a single long word where the limit falls', () => {
    expect(excerpt('Supercalifragilisticexpialidocious', 10)).toBe('Supercalif…');
  });

  it('never splits an emoji', () => {
    expect(excerpt('😀😀😀😀😀', 3)).toBe('😀😀😀…');
  });
});
