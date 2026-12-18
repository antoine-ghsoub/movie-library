import { describe, expect, it } from 'vitest';
import { normaliseReviewBody } from './review-body.js';

describe('normaliseReviewBody', () => {
  it('keeps ordinary text, including HTML and Markdown, exactly as typed', () => {
    const body = 'A <b>great</b> film & **bold** claims: 5 > 3. Émotion, 映画, 🎬❤️.';

    expect(normaliseReviewBody(body)).toBe(body);
  });

  it('trims surrounding whitespace', () => {
    expect(normaliseReviewBody('  \n\t Great film. \n  ')).toBe('Great film.');
  });

  it('turns Windows and old Mac line breaks into \\n', () => {
    expect(normaliseReviewBody('one\r\ntwo\rthree\nfour')).toBe('one\ntwo\nthree\nfour');
  });

  it('turns tabs into spaces', () => {
    expect(normaliseReviewBody('Plot:\t9/10')).toBe('Plot: 9/10');
  });

  it('removes control characters other than newlines', () => {
    const raw = 'be\u0000ll\u0007 \u001b[31mred\u001b[0m del\u007f c1\u0085\u009f end';

    expect(normaliseReviewBody(raw)).toBe('bell [31mred[0m del c1 end');
  });

  it('keeps up to two consecutive blank lines', () => {
    const body = 'one\n\ntwo\n\n\nthree';

    expect(normaliseReviewBody(body)).toBe(body);
  });

  it('collapses more than two consecutive blank lines to two', () => {
    expect(normaliseReviewBody('one\n\n\n\ntwo\n\n\n\n\n\n\nthree')).toBe(
      'one\n\n\ntwo\n\n\nthree',
    );
  });

  it('counts whitespace-only lines as blank', () => {
    expect(normaliseReviewBody('one\n  \n\t\n \u00a0 \n\ntwo')).toBe('one\n\n\ntwo');
  });

  it('counts lines emptied by removed control characters as blank', () => {
    expect(normaliseReviewBody('one\n\u0000\n\u0001\n\u0002\ntwo')).toBe('one\n\n\ntwo');
  });

  it('returns an empty string for a body of whitespace and control characters', () => {
    expect(normaliseReviewBody(' \u0000\r\n\t\u0007 ')).toBe('');
  });
});
