// Container health probe: the image's HEALTHCHECK runs `node healthcheck.mjs` inside the
// container. Exit code 0 means healthy, 1 unhealthy. It uses Node's built-in fetch, so the
// image needs no curl or wget.
//
// 127.0.0.1 rather than localhost: the server listens on 0.0.0.0 (IPv4), and localhost may
// resolve to the IPv6 address ::1 first. The 3 s timeout stays below the HEALTHCHECK timeout
// (5 s), so a hung server is reported by this script instead of being killed by Docker.
const url = `http://127.0.0.1:${process.env.PORT ?? '4100'}/ready`;

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) {
    console.error(`unhealthy: GET ${url} returned ${response.status}`);
    process.exit(1);
  }
} catch (error) {
  // fetch reports network errors as "fetch failed" with the system error code in `cause`.
  const code = error.cause?.code ? ` (${error.cause.code})` : '';
  console.error(`unhealthy: GET ${url} failed: ${error.message}${code}`);
  process.exit(1);
}

// Exit now instead of waiting for the keep-alive connection to close.
process.exit(0);
