import { Logger } from '@nestjs/common';
import {
  AiError,
  type AiClient,
  type AiErrorKind,
  type AiStructuredRequest,
  type AiStructuredResponse,
} from './ai-client.js';

/** Model used for search: the fastest one (about 10 s per call). */
const MODEL = 'haiku';
/** How long the endpoint may spend on the model. */
const ENDPOINT_TIMEOUT_MS = 60_000;
/** Our own limit for the whole HTTP exchange: the endpoint's timeout plus a margin. */
export const REQUEST_TIMEOUT_MS = 70_000;
/** Retry-After values above this are treated as this (a day). */
const MAX_RETRY_AFTER_SECONDS = 24 * 60 * 60;

export interface HttpAiClientOptions {
  /** AI_API_URL, for example `http://<ip>:<port>`. */
  url: string;
  apiKey: string;
  /** Abort the whole exchange after this many milliseconds. Tests pass a short value. */
  requestTimeoutMs?: number;
}

/**
 * Client of the AI endpoint (`POST {AI_API_URL}/api/structured`), using the global fetch.
 *
 * No retries: the key allows one request at a time and 10 a minute, so the caller decides what
 * to do with a failure (the search service falls back to the rule-based interpretation).
 *
 * Secrets: the key lives in an ES private field (not shown by console.log or JSON.stringify) and
 * is only ever written to the Authorization header. Log lines and errors carry the outcome kind,
 * the HTTP status and the duration, never the URL, the headers or the endpoint's reply.
 */
export class HttpAiClient implements AiClient {
  private readonly logger = new Logger('AiClient');
  readonly #endpoint: string;
  readonly #authorization: string;
  private readonly requestTimeoutMs: number;

  constructor(options: HttpAiClientOptions) {
    // String concatenation, not new URL(path, base), so a path prefix in AI_API_URL is kept.
    this.#endpoint = `${options.url.replace(/\/+$/, '')}/api/structured`;
    this.#authorization = `Bearer ${options.apiKey}`;
    this.requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  async structured(
    request: AiStructuredRequest,
    signal?: AbortSignal,
  ): Promise<AiStructuredResponse> {
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    const timeout = AbortSignal.timeout(this.requestTimeoutMs);

    let status: number | undefined;
    try {
      const response = await fetch(this.#endpoint, {
        method: 'POST',
        headers: { Authorization: this.#authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: request.prompt,
          ...(request.system === undefined ? {} : { system: request.system }),
          schema: request.schema,
          model: request.model ?? MODEL,
          timeoutMs: request.timeoutMs ?? ENDPOINT_TIMEOUT_MS,
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      status = response.status;

      if (status !== 200) {
        // The error body is not read: it is not needed and must not end up in the logs.
        await response.body?.cancel().catch(() => undefined);
        throw new AiError(kindForStatus(status), {
          status,
          retryAfterSeconds:
            status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined,
        });
      }

      const result = parseEnvelope(await response.text(), elapsed());
      this.logger.log(`AI call succeeded: status=200 durationMs=${elapsed()}`);
      return result;
    } catch (error) {
      const failure = toAiError(error, status, signal?.aborted === true);
      this.logger.warn(
        `AI call failed: kind=${failure.kind} status=${status ?? '-'} durationMs=${elapsed()}`,
      );
      throw failure;
    }
  }
}

function kindForStatus(status: number): AiErrorKind {
  switch (status) {
    case 400:
      return 'bad_request';
    case 401:
    case 403:
      return 'unauthorized';
    case 429:
      return 'rate_limited';
    case 504:
      return 'timeout';
    default:
      // 502 (the model failed) and anything unexpected, such as a 404 from a wrong URL.
      return 'unavailable';
  }
}

/** Checks the 200 body: JSON with a `structured` member. Its content is validated later. */
function parseEnvelope(text: string, measuredMs: number): AiStructuredResponse {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AiError('invalid_output', { status: 200 });
  }
  if (typeof body !== 'object' || body === null || !('structured' in body)) {
    throw new AiError('invalid_output', { status: 200 });
  }
  const envelope = body as { structured: unknown; durationMs?: unknown; model?: unknown };
  if (envelope.structured === undefined || envelope.structured === null) {
    throw new AiError('invalid_output', { status: 200 });
  }
  return {
    structured: envelope.structured,
    durationMs: typeof envelope.durationMs === 'number' ? envelope.durationMs : measuredMs,
    model: typeof envelope.model === 'string' ? envelope.model : MODEL,
  };
}

/**
 * Maps anything thrown during the exchange to an AiError. An abort by the caller (the search
 * queue closing on shutdown) is `unavailable`: the endpoint was not too slow, we stopped waiting.
 * Our own timeout is `timeout`; any other fetch failure (refused, reset, DNS) is `unavailable`.
 * The original error is dropped on purpose: its message can contain the address.
 */
function toAiError(error: unknown, status: number | undefined, abortedByCaller: boolean): AiError {
  if (error instanceof AiError) {
    return error;
  }
  if (abortedByCaller) {
    return new AiError('unavailable', { status });
  }
  // Aborted fetches reject with a DOMException; checking the name works for every realm.
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new AiError('timeout', { status });
  }
  return new AiError('unavailable', { status });
}

/**
 * Retry-After is either a number of seconds or an HTTP date. Returns whole seconds (at least 1,
 * at most a day), or undefined when the header is absent or unreadable.
 */
export function parseRetryAfter(
  value: string | null,
  now: number = Date.now(),
): number | undefined {
  if (value === null || value.trim() === '') {
    return undefined;
  }
  const text = value.trim();
  const seconds = /^\d+$/.test(text) ? Number(text) : (Date.parse(text) - now) / 1000;
  if (!Number.isFinite(seconds)) {
    return undefined;
  }
  return Math.min(Math.max(Math.ceil(seconds), 1), MAX_RETRY_AFTER_SECONDS);
}
