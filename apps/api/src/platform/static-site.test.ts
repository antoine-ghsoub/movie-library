import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { acceptedEncodings, resolveInside } from './static-site.js';

describe('resolveInside', () => {
  const root = resolve('web-dist');

  it('maps URL paths to files inside the root', () => {
    expect(resolveInside(root, '/')).toBe(root);
    expect(resolveInside(root, '/index.html')).toBe(join(root, 'index.html'));
    expect(resolveInside(root, '/assets/app-abc123.js')).toBe(
      join(root, 'assets', 'app-abc123.js'),
    );
  });

  it('decodes percent-encoding', () => {
    expect(resolveInside(root, '/assets/a%20b.js')).toBe(join(root, 'assets', 'a b.js'));
  });

  it('keeps ".." inside the root when it does not climb out of it', () => {
    expect(resolveInside(root, '/assets/../index.html')).toBe(join(root, 'index.html'));
  });

  it.each([
    ['/../package.json'],
    ['/assets/../../package.json'],
    ['/..%2fpackage.json'],
    ['/..%2F..%2Fpackage.json'],
    ['/%2e%2e/package.json'],
    ['/..%5cpackage.json'],
    ['/%2e%2e%5c%2e%2e%5cpackage.json'],
  ])('rejects a path that climbs out of the root: %s', (urlPath) => {
    expect(resolveInside(root, urlPath)).toBeNull();
  });

  it.each([['/.env'], ['/.git/config'], ['/assets/.hidden.js']])(
    'rejects hidden files and directories: %s',
    (urlPath) => {
      expect(resolveInside(root, urlPath)).toBeNull();
    },
  );

  it('rejects malformed percent-encoding and NUL bytes', () => {
    expect(resolveInside(root, '/%E0%A4%A')).toBeNull();
    expect(resolveInside(root, '/index.html%00.png')).toBeNull();
  });
});

describe('acceptedEncodings', () => {
  it('lists the codings of an Accept-Encoding header', () => {
    expect(acceptedEncodings('gzip, deflate, br, zstd')).toEqual(
      new Set(['gzip', 'deflate', 'br', 'zstd']),
    );
  });

  it('drops codings refused with q=0 and ignores case and spacing', () => {
    expect(acceptedEncodings('BR;q=0, gzip ; q=0.5, identity;q=0.000')).toEqual(new Set(['gzip']));
  });

  it('is empty without a header', () => {
    expect(acceptedEncodings(undefined)).toEqual(new Set());
    expect(acceptedEncodings('')).toEqual(new Set());
  });
});
