import { describe, expect, it } from 'vitest';
import { clientAddressKey } from './address-key.js';

describe('clientAddressKey', () => {
  it('keeps an IPv4 address as it is', () => {
    expect(clientAddressKey('203.0.113.7')).toBe('203.0.113.7');
  });

  it.each([['::ffff:203.0.113.7'], ['::FFFF:203.0.113.7'], ['0:0:0:0:0:ffff:203.0.113.7']])(
    'reads the IPv4-mapped address %s as the IPv4 address',
    (ip) => {
      expect(clientAddressKey(ip)).toBe('203.0.113.7');
    },
  );

  it('groups IPv6 addresses by their /64 prefix', () => {
    const key = clientAddressKey('2001:db8:1:2::1');

    expect(key).toBe('2001:db8:1:2::/64');
    expect(clientAddressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(key);
    expect(clientAddressKey('2001:0DB8:0001:0002:0000:0000:0000:0042')).toBe(key);
    expect(clientAddressKey('2001:db8:1:3::1')).not.toBe(key);
    expect(clientAddressKey('2001:db8:2:2::1')).not.toBe(key);
  });

  it('drops an IPv6 zone index', () => {
    expect(clientAddressKey('fe80::1%eth0')).toBe(clientAddressKey('fe80::2'));
  });

  it('keeps IPv4 and IPv6 loopback apart from real clients', () => {
    expect(clientAddressKey('127.0.0.1')).toBe('127.0.0.1');
    expect(clientAddressKey('::1')).toBe('::1');
  });

  it('gives every request without an address the same key', () => {
    expect(clientAddressKey(undefined)).toBe('unknown');
    expect(clientAddressKey('')).toBe('unknown');
  });
});
