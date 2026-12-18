// Polite, cached JSON client for the Wikimedia endpoints used by the builder.
//
// Rules enforced here (see README "Network etiquette"):
// - one descriptive User-Agent, nothing personal in any request;
// - strictly sequential requests with a minimum gap per host (longer after a slow request);
// - up to MAX_ATTEMPTS attempts with growing backoff, honouring Retry-After;
// - a 200 response is only accepted once its body parses as JSON;
// - every raw response body is cached (gzipped) so reruns are offline and resumable.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';

export const USER_AGENT = 'movie-library-seed-builder/1.0 (demo project; one-off snapshot)';

/** Minimum gap between the end of one request and the start of the next, per host. */
const MIN_GAP_MS = {
  'query.wikidata.org': 2_000,
  'www.wikidata.org': 2_000,
  // Under 4 s drew "You are making too many requests"; 4 s still drew HTTP 429 on about 1 call in 10.
  'en.wikipedia.org': 6_000,
};
const DEFAULT_GAP_MS = 6_000;
const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [5_000, 15_000, 30_000, 60_000]; // wait before attempts 2, 3, 4, 5
const REQUEST_TIMEOUT_MS = 120_000;

/** An error that retrying cannot fix (bad query, unknown API parameter, 4xx other than 429). */
class PermanentError extends Error {}

/**
 * @param {{ cacheDir: string, log?: (message: string) => void }} options
 */
export function createClient({ cacheDir, log = (message) => console.error(message) }) {
  mkdirSync(cacheDir, { recursive: true });
  const lastRequest = new Map(); // host -> { endedAt, durationMs }
  const stats = { cached: 0, fetched: 0, retried: 0 };

  /**
   * Waits the host's minimum gap, and at least as long as the previous request took, so a
   * slow SPARQL query is followed by an equally long pause. That keeps us under the query
   * service's per-minute processing budget, which otherwise answers HTTP 429.
   */
  async function waitForTurn(host) {
    const previous = lastRequest.get(host);
    if (!previous) return;
    const gap = Math.max(MIN_GAP_MS[host] ?? DEFAULT_GAP_MS, previous.durationMs);
    const elapsed = Date.now() - previous.endedAt;
    if (elapsed < gap) await sleep(gap - elapsed);
  }

  async function sendOnce(url, init) {
    const { host } = new URL(url);
    await waitForTurn(host);
    const startedAt = Date.now();
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return { response, text: await response.text() };
    } finally {
      lastRequest.set(host, { endedAt: Date.now(), durationMs: Date.now() - startedAt });
    }
  }

  /** Sends the request until it yields parseable JSON, returning both the raw text and the parsed value. */
  async function fetchWithRetries(name, url, init) {
    for (let attempt = 1; ; attempt += 1) {
      let failure;
      let retryAfterMs = 0;
      try {
        const { response, text } = await sendOnce(url, init);
        retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
        if (response.ok) {
          const json = parseJson(text);
          if (json === undefined)
            failure = `HTTP ${response.status} but the body is not valid JSON (${text.length} bytes)`;
          else if (json.error?.code === 'maxlag') failure = 'server lagged (maxlag)';
          else if (json.error)
            throw new PermanentError(`API error ${json.error.code}: ${json.error.info}`);
          else return { text, json };
        } else if (response.status === 429 || response.status >= 500) {
          failure = `HTTP ${response.status}`;
        } else {
          throw new PermanentError(`HTTP ${response.status}: ${text.slice(0, 200)}`);
        }
      } catch (error) {
        if (error instanceof PermanentError) throw new Error(`${name}: ${error.message}`);
        failure = `network error: ${error.message}`;
      }

      if (attempt === MAX_ATTEMPTS)
        throw new Error(`${name}: giving up after ${MAX_ATTEMPTS} attempts (${failure})`);
      const delay = Math.max(retryAfterMs, BACKOFF_MS[attempt - 1]);
      stats.retried += 1;
      log(
        `  ${name}: ${failure}; retrying in ${Math.round(delay / 1000)} s (attempt ${attempt + 1}/${MAX_ATTEMPTS})`,
      );
      await sleep(delay);
    }
  }

  /**
   * Fetches a JSON document, from the on-disk cache when this exact request was made before.
   * @param {string} name   short label used for the cache file name and log lines
   * @param {string} url
   * @param {{ form?: Record<string, string>, accept?: string }} [options]  `form` turns the request into a POST
   */
  async function getJson(name, url, { form, accept = 'application/json' } = {}) {
    const body = form ? new URLSearchParams(form).toString() : undefined;
    const cacheFile = join(cacheDir, `${name}-${hashOf(url, body)}.json.gz`);
    if (existsSync(cacheFile)) {
      stats.cached += 1;
      return JSON.parse(gunzipSync(readFileSync(cacheFile)).toString('utf8'));
    }

    const headers = { 'User-Agent': USER_AGENT, Accept: accept };
    if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const { text, json } = await fetchWithRetries(name, url, {
      method: body ? 'POST' : 'GET',
      headers,
      body,
    });
    writeFileSync(cacheFile, gzipSync(text));
    stats.fetched += 1;
    return json;
  }

  return { getJson, stats };
}

function hashOf(url, body = '') {
  return createHash('sha256').update(`${url}\n${body}`).digest('hex').slice(0, 16);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Retry-After is either a number of seconds or an HTTP date; returns milliseconds (0 when absent). */
export function parseRetryAfter(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, date - Date.now());
}
