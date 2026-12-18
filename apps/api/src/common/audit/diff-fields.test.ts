import { describe, expect, it } from 'vitest';
import { diffFields } from './diff-fields.js';

describe('diffFields', () => {
  it('lists only the fields that changed', () => {
    expect(
      diffFields(
        { title: 'Alien', year: 1979, runtimeMinutes: 117 },
        { title: 'Aliens', year: 1979, runtimeMinutes: 137 },
      ),
    ).toEqual({
      title: { from: 'Alien', to: 'Aliens' },
      runtimeMinutes: { from: 117, to: 137 },
    });
  });

  it('returns an empty object when nothing changed', () => {
    expect(
      diffFields({ title: 'Alien', genres: ['horror'] }, { title: 'Alien', genres: ['horror'] }),
    ).toEqual({});
  });

  it('compares arrays by content and keeps their order significant', () => {
    expect(diffFields({ genres: ['horror', 'sci-fi'] }, { genres: ['sci-fi', 'horror'] })).toEqual({
      genres: { from: ['horror', 'sci-fi'], to: ['sci-fi', 'horror'] },
    });
  });

  it('records dates as ISO strings and treats undefined as null', () => {
    const deletedAt = new Date('2026-12-18T10:00:00.000Z');

    expect(
      diffFields<{ deletedAt?: Date | null; country?: string | null }>(
        { deletedAt: null, country: undefined },
        { deletedAt, country: null },
      ),
    ).toEqual({ deletedAt: { from: null, to: '2026-12-18T10:00:00.000Z' } });
  });

  it('includes fields present on one side only', () => {
    expect(diffFields<{ a?: number; b?: number }>({ a: 1 }, { b: 2 })).toEqual({
      a: { from: 1, to: null },
      b: { from: null, to: 2 },
    });
  });

  it('can be restricted to some fields', () => {
    const before = { title: 'Alien', updatedAt: new Date(1) };
    const after = { title: 'Aliens', updatedAt: new Date(2) };

    expect(diffFields(before, after, ['title'])).toEqual({
      title: { from: 'Alien', to: 'Aliens' },
    });
  });
});
