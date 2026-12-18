import type { Server } from 'node:http';

/**
 * Timeouts of the Node HTTP server. The app faces the public internet directly, so they bound
 * what a slow or idle client can hold on to. Node enforces the header and request limits on a
 * 30-second sweep, so a slow client may get up to 30 s more.
 */
export const SERVER_TIMEOUTS = {
  // An idle keep-alive connection is closed after 5 s (Node's default, stated here on purpose):
  // a browser reconnects cheaply, and idle sockets on a public port cost memory.
  keepAliveTimeout: 5_000,
  // The full request headers must arrive within 10 s (slowloris protection). Node requires this
  // to be longer than keepAliveTimeout.
  headersTimeout: 10_000,
  // The full request, body included, must arrive within 30 s. This covers receiving only: a
  // handler may take longer to answer, as the AI search does (up to about 80 s: 10 s in the AI
  // queue plus the 70 s limit on the call).
  requestTimeout: 30_000,
  // No socket inactivity timeout: it would cut the connection while the AI search is waiting
  // for the model and nothing is being sent.
  timeout: 0,
} as const;

export function applyServerTimeouts(server: Server): void {
  server.keepAliveTimeout = SERVER_TIMEOUTS.keepAliveTimeout;
  server.headersTimeout = SERVER_TIMEOUTS.headersTimeout;
  server.requestTimeout = SERVER_TIMEOUTS.requestTimeout;
  server.timeout = SERVER_TIMEOUTS.timeout;
}
