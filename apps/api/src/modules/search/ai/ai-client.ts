/** Models the AI endpoint offers. */
export type AiModel = 'haiku' | 'sonnet' | 'opus';

/** Body of `POST {AI_API_URL}/api/structured`. */
export interface AiStructuredRequest {
  prompt: string;
  system?: string;
  /** JSON Schema the answer must match. */
  schema: Record<string, unknown>;
  model?: AiModel;
  /** How long the endpoint may spend on the model, in milliseconds (endpoint maximum 120000). */
  timeoutMs?: number;
}

/** A successful answer. `structured` is untrusted until validated (see normalise-ai-output.ts). */
export interface AiStructuredResponse {
  structured: unknown;
  durationMs: number;
  model: string;
}

/**
 * Why an AI call failed:
 * - `timeout`: no answer in time (our own abort, or the endpoint's 504);
 * - `unavailable`: network error, the endpoint's 502, or any other unexpected status;
 * - `unauthorized`: the endpoint rejected the API key (401/403);
 * - `bad_request`: the endpoint rejected the request body (400);
 * - `rate_limited`: the key is over its quota (429);
 * - `invalid_output`: the answer was not JSON, or not usable.
 */
export const AI_ERROR_KINDS = [
  'timeout',
  'unavailable',
  'unauthorized',
  'bad_request',
  'rate_limited',
  'invalid_output',
] as const;
export type AiErrorKind = (typeof AI_ERROR_KINDS)[number];

/** A failed AI call. Its message never contains the URL, the key or the endpoint's reply. */
export class AiError extends Error {
  /** HTTP status of the endpoint's reply, when there was one. */
  readonly status: number | undefined;
  /** From the endpoint's Retry-After header (429 only), when present. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    readonly kind: AiErrorKind,
    options: { status?: number; retryAfterSeconds?: number } = {},
  ) {
    super(`AI request failed: ${kind}`);
    this.name = 'AiError';
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

/**
 * The AI endpoint as the search service sees it. Implementations: HttpAiClient (the real
 * endpoint) and FakeAiClient (development and tests). Both reject with AiError only.
 */
export interface AiClient {
  structured(request: AiStructuredRequest, signal?: AbortSignal): Promise<AiStructuredResponse>;
}

/**
 * Injection token: `@Inject(AI_CLIENT) client: AiClient | null`. The value is null when AI search
 * is disabled (production without AI configuration).
 */
export const AI_CLIENT = Symbol('AI_CLIENT');
