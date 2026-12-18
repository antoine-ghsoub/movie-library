import { describe, expect, it } from 'vitest';
import { escapeLike, namePatterns } from './name-search.js';

describe('escapeLike', () => {
  it('escapes the LIKE wildcards and the escape character itself', () => {
    expect(escapeLike('100%_off\\')).toBe('100\\%\\_off\\\\');
    expect(escapeLike('Denis Villeneuve')).toBe('Denis Villeneuve');
  });
});

describe('namePatterns', () => {
  it('builds the prefix, word-prefix and substring patterns from escaped text', () => {
    expect(namePatterns('de_n')).toEqual({
      prefix: 'de\\_n%',
      wordPrefix: '% de\\_n%',
      anywhere: '%de\\_n%',
    });
  });
});
