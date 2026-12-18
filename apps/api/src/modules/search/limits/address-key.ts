import { normalizeIp } from '@nestjs/throttler';

/** One client's network: a whole /64 is usually handed to one household or one server. */
const IPV6_PREFIX_LENGTH = 64;

/**
 * The key that groups one client's requests in the AI budgets:
 *
 * - an IPv4 address as it is;
 * - an IPv6 address by its /64 prefix (`2001:db8:1:2::/64`), so that rotating through the
 *   addresses of one network does not give a new budget each time;
 * - an IPv4-mapped IPv6 address (`::ffff:203.0.113.7`, how a dual-stack socket reports an IPv4
 *   client) as the IPv4 address.
 *
 * Uses the rate limiter's own normalisation, so the HTTP limits and the AI budgets agree on what
 * one client is. `ip` is `request.ip`, which Express leaves undefined once the socket is gone.
 */
export function clientAddressKey(ip: string | undefined): string {
  return ip ? normalizeIp(ip, IPV6_PREFIX_LENGTH) : 'unknown';
}
