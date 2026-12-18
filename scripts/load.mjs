// Load test of a running Movie Library: a read-heavy mix of what browsers do, at a fixed number
// of connections, with pass/fail thresholds.
//
//   node scripts/load.mjs [BASE_URL]            default http://localhost:4100
//
// Environment (all optional):
//   CONNECTIONS   concurrent connections                                  default 20
//   DURATION_S    seconds of load                                         default 60
//   MAX_P99_MS    p99 latency budget in milliseconds (see BUDGET below)  default 500
//   MAX_P95_MS    p95 latency budget in milliseconds (the plan's target)  default 300
//   METRICS_FILE  if set, the results are appended to it as key=value lines (CI job summary)
//
// The mix per request: catalog pages and sorts, searches, filter combinations, movie details,
// facets, genres, the SPA's static files, and about one request in ten signed in as the demo
// member (who am I, watchlist, a movie with my rating). The member signs in once, before the
// load: logins are deliberately expensive (argon2) and limited to 5 a minute.
//
// The rate limiter. The API allows 120 requests a minute per client IP and route, so from one
// address a load test would mostly measure 429 responses. Every request here carries an
// X-Forwarded-For address from a pool of 1,024 simulated clients, each staying far below the
// limit (at 500 requests a second, about 15 a minute per address on the busiest route). The API
// only believes that header when it runs with TRUST_PROXY=true, which CI sets in a compose
// override for its container job (.github/ci/compose.load.yaml). The production command
// (scripts/run-command.sh) never sets it: there the app is reached directly, and trusting the
// header would let any client pick its own address and escape the limit. The limiter stays on
// throughout, so its cost is part of what is measured. Without TRUST_PROXY the run fails on the
// first 429 with an explanation.
//
// BUDGET: the first CI run under the production limits (1 CPU, 512 MB, 20 connections, about
// 450 requests a second) measured p50 23 ms, p95 156 ms, p99 227 ms. The p99 budget of 500 ms
// gives that a little over twice its value for runner noise; a regression that doubles the
// latency fails. The p95 is also held to the plan's 300 ms target.
import autocannon from 'autocannon';
import { appendFileSync } from 'node:fs';

const BASE_URL = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:4100').replace(
  /\/$/,
  '',
);
const CONNECTIONS = Number(process.env.CONNECTIONS ?? 20);
const DURATION_S = Number(process.env.DURATION_S ?? 60);
const MAX_P99_MS = Number(process.env.MAX_P99_MS ?? 500);
const MAX_P95_MS = Number(process.env.MAX_P95_MS ?? 300);
const METRICS_FILE = process.env.METRICS_FILE ?? '';

const CLIENT_POOL = 1024;
const SEARCHES = ['matrix', 'godfather', 'star', 'love', 'war', 'night', 'king', 'dark', 'man'];
const FILTERS = [
  'genre=drama&yearFrom=1990&yearTo=1999',
  'genre=comedy&genre=romance',
  'genre=action&minRating=7',
  'yearFrom=2000&runtimeMax=100&sort=year',
  'genre=animation&sort=title',
  'minRating=8&sort=-rating',
  'language=English&runtimeMin=120',
];
const SORTS = ['popular', 'title', 'year', '-year', '-rating', '-created'];

let clientCounter = 0;
/** The next simulated client address (10.0.0.0 to 10.0.3.255), round robin. */
function nextClientAddress() {
  const n = clientCounter++ % CLIENT_POOL;
  return `10.0.${n >> 8}.${n & 255}`;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

async function getJson(path, init = {}) {
  const response = await fetch(BASE_URL + path, init);
  if (!response.ok) {
    throw new Error(`GET ${path} returned ${response.status}`);
  }
  return response.json();
}

/** Movie ids, static asset paths and a member session, gathered once before the load. */
async function prepare() {
  const movieIds = [];
  let cursor = null;
  for (let page = 0; page < 4; page++) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const list = await getJson(`/api/v1/movies${query}`);
    movieIds.push(...list.items.map((movie) => movie.id));
    cursor = list.nextCursor;
    if (!cursor) break;
  }

  const index = await (await fetch(BASE_URL + '/', { headers: { Accept: 'text/html' } })).text();
  const assets = [...new Set(index.match(/\/assets\/[\w.-]+\.(?:js|css)/g) ?? [])];
  if (assets.length === 0) {
    throw new Error('index.html references no /assets files');
  }

  // The public demo member, as published by GET /meta (never hard-coded here).
  const meta = await getJson('/api/v1/meta');
  const member = meta.demoAccounts.find((account) => account.role === 'member');
  if (!member) {
    throw new Error('GET /api/v1/meta lists no public member account');
  }
  const login = await fetch(BASE_URL + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ email: member.email, password: member.password }),
  });
  if (login.status !== 200) {
    throw new Error(`member login returned ${login.status}`);
  }
  const sessionCookie = login.headers.get('set-cookie')?.split(';')[0];
  if (!sessionCookie) {
    throw new Error('member login set no session cookie');
  }
  return { movieIds, assets, sessionCookie };
}

/** One request of the mix: [path, extra headers]. Weights are out of 100. */
function nextRequest({ movieIds, assets, sessionCookie }) {
  const roll = Math.random() * 100;
  const member = { Cookie: sessionCookie };
  if (roll < 20) return [`/api/v1/movies?sort=${pick(SORTS)}`, {}];
  if (roll < 35) return [`/api/v1/movies?q=${pick(SEARCHES)}`, {}];
  if (roll < 50) return [`/api/v1/movies?${pick(FILTERS)}`, {}];
  if (roll < 70) return [`/api/v1/movies/${pick(movieIds)}`, {}];
  if (roll < 75) return ['/api/v1/catalog/facets', {}];
  if (roll < 78) return ['/api/v1/genres', {}];
  if (roll < 80) return ['/', { Accept: 'text/html', 'Accept-Encoding': 'br, gzip' }];
  if (roll < 90) return [pick(assets), { 'Accept-Encoding': 'br, gzip' }];
  if (roll < 93) return ['/api/v1/auth/me', member];
  if (roll < 96) return ['/api/v1/me/watchlist', member];
  return [`/api/v1/movies/${pick(movieIds)}`, member];
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

async function main() {
  console.log(`Load test against ${BASE_URL}: ${CONNECTIONS} connections for ${DURATION_S} s`);
  const context = await prepare();

  const latencies = [];
  const statusCounts = new Map();
  const instance = autocannon({
    url: BASE_URL,
    connections: CONNECTIONS,
    duration: DURATION_S,
    timeout: 10,
    requests: [
      {
        method: 'GET',
        setupRequest: (request) => {
          const [path, headers] = nextRequest(context);
          return {
            ...request,
            path,
            headers: { ...headers, 'X-Forwarded-For': nextClientAddress() },
          };
        },
      },
    ],
  });
  instance.on('response', (_client, statusCode, _bytes, responseTimeMs) => {
    latencies.push(responseTimeMs);
    statusCounts.set(statusCode, (statusCounts.get(statusCode) ?? 0) + 1);
  });
  const result = await instance;

  await fetch(BASE_URL + '/api/v1/auth/logout', {
    method: 'POST',
    headers: { Cookie: context.sessionCookie, 'X-Requested-With': 'XMLHttpRequest' },
  }).catch(() => undefined);

  latencies.sort((a, b) => a - b);
  const count = (predicate) =>
    [...statusCounts].reduce((sum, [code, n]) => (predicate(code) ? sum + n : sum), 0);
  const metrics = {
    load_connections: CONNECTIONS,
    load_duration_s: DURATION_S,
    load_requests: latencies.length,
    load_rps: Math.round(latencies.length / DURATION_S),
    load_p50_ms: percentile(latencies, 50).toFixed(1),
    load_p95_ms: percentile(latencies, 95).toFixed(1),
    load_p99_ms: percentile(latencies, 99).toFixed(1),
    load_max_ms: (latencies.at(-1) ?? 0).toFixed(1),
    load_non2xx: count((code) => code < 200 || code >= 300),
    load_429: count((code) => code === 429),
    load_5xx: count((code) => code >= 500),
    load_errors: result.errors + result.timeouts,
  };

  for (const [key, value] of Object.entries(metrics)) console.log(`${key}=${value}`);
  console.log(
    `status codes: ${[...statusCounts]
      .sort()
      .map(([code, n]) => `${code}: ${n}`)
      .join(', ')}`,
  );
  if (METRICS_FILE) {
    appendFileSync(
      METRICS_FILE,
      Object.entries(metrics)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
    );
  }

  const failures = [];
  if (metrics.load_requests === 0) failures.push('no responses at all');
  if (metrics.load_5xx > 0) failures.push(`${metrics.load_5xx} responses with a 5xx status`);
  if (metrics.load_errors > 0) {
    failures.push(`${metrics.load_errors} connection errors or timeouts`);
  }
  if (metrics.load_429 > 0) {
    failures.push(
      `${metrics.load_429} responses were rate limited (429): start the API with TRUST_PROXY=true ` +
        'so that each simulated client is limited on its own (see the comment at the top)',
    );
  }
  if (metrics.load_non2xx > metrics.load_429 + metrics.load_5xx) {
    failures.push('responses with other non-2xx statuses: the scenario requests a wrong path');
  }
  if (Number(metrics.load_p95_ms) > MAX_P95_MS) {
    failures.push(`p95 latency ${metrics.load_p95_ms} ms is over the ${MAX_P95_MS} ms budget`);
  }
  if (Number(metrics.load_p99_ms) > MAX_P99_MS) {
    failures.push(`p99 latency ${metrics.load_p99_ms} ms is over the ${MAX_P99_MS} ms budget`);
  }

  if (failures.length > 0) {
    for (const failure of failures) console.log(`FAIL  ${failure}`);
    process.exitCode = 1;
  } else {
    console.log(
      `PASS  ${metrics.load_rps} requests/s, p50 ${metrics.load_p50_ms} ms, p95 ` +
        `${metrics.load_p95_ms} ms (budget ${MAX_P95_MS}), p99 ${metrics.load_p99_ms} ms (budget ` +
        `${MAX_P99_MS}), ` +
        'no 5xx, no errors',
    );
  }
}

main().catch((error) => {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
});
