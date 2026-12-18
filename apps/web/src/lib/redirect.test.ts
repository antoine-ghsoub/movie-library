import { describe, expect, it } from 'vitest';
import { loginPath, safeNextPath } from '@/lib/redirect';

describe('loginPath', () => {
  it('carries the full current location in `next`', () => {
    expect(loginPath({ pathname: '/watchlist', search: '?sort=title', hash: '#top' })).toBe(
      '/login?next=%2Fwatchlist%3Fsort%3Dtitle%23top',
    );
  });

  it('leaves `next` out where it would be pointless', () => {
    expect(loginPath()).toBe('/login');
    expect(loginPath({ pathname: '/' })).toBe('/login');
    expect(loginPath({ pathname: '/login', search: '?next=%2Fadmin' })).toBe('/login');
    expect(loginPath({ pathname: '/register' })).toBe('/login');
  });
});

describe('safeNextPath', () => {
  it('accepts paths on this site', () => {
    expect(safeNextPath('/movies/42?tab=reviews')).toBe('/movies/42?tab=reviews');
  });

  it.each([
    null,
    '',
    'https://evil.example',
    '//evil.example/path',
    '/\\evil.example',
    'javascript:alert(1)',
    'movies/42',
    '/movies\n/42',
  ])('falls back to the catalog for %j', (next) => {
    expect(safeNextPath(next)).toBe('/');
  });
});
