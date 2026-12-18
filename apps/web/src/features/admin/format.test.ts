import { describe, expect, it } from 'vitest';
import { formatDiffValue } from '@/features/admin/components/AuditDiff';
import { readAuditFilters, readUserFilters, writeAuditFilters } from '@/features/admin/filters';
import { formatBytes, formatDuration, formatRelativeTime } from '@/features/admin/format';
import { fileNameFromDisposition } from '@/features/admin/queries';

describe('admin formatting', () => {
  it.each([
    [0, '0 B'],
    [1023, '1023 B'],
    [1536, '1.5 KiB'],
    [512 * 1024 * 1024, '512 MiB'],
    [3 * 1024 ** 3, '3.0 GiB'],
  ])('formats %d bytes as %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });

  it.each([
    [0, '0 s'],
    [59, '59 s'],
    [3600, '1 h'],
    [7980, '2 h 13 min'],
    [90_061, '1 d 1 h'],
  ])('formats %d seconds as %s', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });

  it('formats times relative to now', () => {
    const now = Date.parse('2026-12-18T12:00:00.000Z');
    expect(formatRelativeTime('2026-12-18T11:55:00.000Z', now)).toBe('5 minutes ago');
    expect(formatRelativeTime('2026-12-17T12:00:00.000Z', now)).toBe('yesterday');
    expect(formatRelativeTime('2026-12-18T12:00:00.000Z', now)).toBe('now');
  });

  it('shows diff values as plain text', () => {
    expect(formatDiffValue(null)).toBeNull();
    expect(formatDiffValue('')).toBeNull();
    expect(formatDiffValue(true)).toBe('yes');
    expect(formatDiffValue(['drama', 'thriller'])).toBe('drama, thriller');
    expect(formatDiffValue({ a: 1 })).toBe('{"a":1}');
    expect(formatDiffValue('<b>x</b>')).toBe('<b>x</b>');
  });

  it('reads the export file name from Content-Disposition', () => {
    expect(fileNameFromDisposition('attachment; filename="movielib-export-2026-12-18.json"')).toBe(
      'movielib-export-2026-12-18.json',
    );
    expect(fileNameFromDisposition('attachment')).toBeNull();
    expect(fileNameFromDisposition(null)).toBeNull();
  });
});

describe('admin URL filters', () => {
  it('keeps only values the API accepts', () => {
    expect(readUserFilters(new URLSearchParams('q=%20ada%20&role=editor'))).toEqual({
      q: 'ada',
      role: 'editor',
    });
    // An over-long search is cut to the API's limit rather than dropped.
    expect(readUserFilters(new URLSearchParams(`q=${'x'.repeat(101)}&role=root`))).toEqual({
      q: 'x'.repeat(100),
    });
    expect(
      readAuditFilters(new URLSearchParams('action=user.disable&entityType=user&actor=12')),
    ).toEqual({ action: 'user.disable', entityType: 'user', actor: 12 });
    expect(
      readAuditFilters(new URLSearchParams('action=User&entityType=movie.x&actor=1.5')),
    ).toEqual({});
  });

  it('writes filters in a fixed order, without empty ones', () => {
    expect(writeAuditFilters({ actor: 3, action: 'demo.reset' }).toString()).toBe(
      'action=demo.reset&actor=3',
    );
    expect(writeAuditFilters({}).toString()).toBe('');
  });
});
