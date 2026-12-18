// Local stand-in for the AI endpoint, for the end-to-end tests. Plain node:http, no dependencies.
//
//   AI_STUB_KEY=<key> [AI_STUB_PORT=4311] node e2e/support/ai-stub.mjs
//
// POST /api/structured behaves like the real endpoint: Bearer key check (401), body shape check
// (400), and on success `{ structured, durationMs, model }` where `structured` is built from the
// JSON Schema the API sent, so it is valid for that schema.
//
// Test control (no key needed; the stub only listens on 127.0.0.1):
//   POST /__control  { mode, delayMs?, retryAfter?, structured? }  sets the NEXT answer only:
//     normal (default)   200, optionally merged with `structured` (properties to force)
//     slow               200 after `delayMs` (default 5000)
//     rate_limited       429 with Retry-After: `retryAfter` (default 2)
//     unavailable        502
//     timeout            504
//     malformed          200 with a body that is not JSON
//   GET  /__control      { calls, callsLastMinute, pausedUntil, last }: what the stub received.
//     `last` describes the last request without its prompt or key.
//   POST /__control/reset  back to normal and forget the counters.
//   GET  /__health     200, for Playwright's webServer readiness check.
//
// Logging: one line per request with the path, the outcome and the duration. Never the key, the
// Authorization header or the prompt.
import { createServer } from 'node:http';

const port = Number(process.env.AI_STUB_PORT ?? 4311);
const apiKey = process.env.AI_STUB_KEY;
if (!apiKey) {
  console.error('ai-stub: AI_STUB_KEY is required');
  process.exit(1);
}

const MODES = ['normal', 'slow', 'rate_limited', 'unavailable', 'timeout', 'malformed'];
const MODELS = ['haiku', 'sonnet', 'opus'];
const MINUTE = 60_000;

/** The answer for the next /api/structured call; reset to normal once used. */
let next = { mode: 'normal' };
/** Times (ms) of every /api/structured call, to report how many fell in the last minute. */
let callTimes = [];
/** Until when (ms) the API was told to back off by our last 429, or 0. */
let pausedUntil = 0;
let last = null;

function log(message) {
  console.log(`ai-stub ${new Date().toISOString()} ${message}`);
}

function send(response, status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  response.end(text);
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Why the body is not a valid /api/structured request, or null when it is. */
function bodyProblem(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'body';
  if (typeof body.prompt !== 'string' || body.prompt.length === 0) return 'prompt';
  if (body.system !== undefined && typeof body.system !== 'string') return 'system';
  if (typeof body.schema !== 'object' || body.schema === null) return 'schema';
  if (body.model !== undefined && !MODELS.includes(body.model)) return 'model';
  if (
    body.timeoutMs !== undefined &&
    (!Number.isInteger(body.timeoutMs) || body.timeoutMs < 1 || body.timeoutMs > 120_000)
  ) {
    return 'timeoutMs';
  }
  const allowed = new Set(['prompt', 'system', 'schema', 'model', 'timeoutMs']);
  const extra = Object.keys(body).find((key) => !allowed.has(key));
  return extra ? `unknown field ${extra}` : null;
}

/** The user's sentence from the API's prompt (`<query>…</query>` at the end), unescaped. */
function readQuery(prompt) {
  const match = /<query>([^<]*)<\/query>\s*$/.exec(prompt);
  if (!match) return '';
  return match[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function typesOf(schema) {
  if (Array.isArray(schema.type)) return schema.type;
  return schema.type ? [schema.type] : [];
}

/**
 * The smallest value valid for `schema`: null where null is allowed, otherwise an empty string,
 * array or zero; objects get every required property. Enough for the flat schemas the API sends.
 */
function emptyValue(schema) {
  const types = typesOf(schema);
  if (types.includes('null')) return null;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  if (types.includes('object')) {
    const value = {};
    for (const key of schema.required ?? Object.keys(schema.properties ?? {})) {
      value[key] = emptyValue(schema.properties?.[key] ?? {});
    }
    return value;
  }
  if (types.includes('array')) return [];
  if (types.includes('string')) return '';
  if (types.includes('number') || types.includes('integer')) return 0;
  if (types.includes('boolean')) return false;
  return null;
}

/** Minimal JSON Schema check (type, enum, required, additionalProperties, items). */
function matchesSchema(value, schema) {
  const types = typesOf(schema);
  const typeOk =
    types.length === 0 ||
    types.some((type) => {
      if (type === 'null') return value === null;
      if (type === 'array') return Array.isArray(value);
      if (type === 'object')
        return typeof value === 'object' && value !== null && !Array.isArray(value);
      if (type === 'integer') return Number.isInteger(value);
      return typeof value === type;
    });
  if (!typeOk) return false;
  if (Array.isArray(schema.enum) && !schema.enum.some((option) => option === value)) return false;
  if (Array.isArray(value) && schema.items) {
    return value.every((item) => matchesSchema(item, schema.items));
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value) && schema.properties) {
    if ((schema.required ?? []).some((key) => !(key in value))) return false;
    for (const [key, item] of Object.entries(value)) {
      const itemSchema = schema.properties[key];
      if (!itemSchema) {
        if (schema.additionalProperties === false) return false;
        continue;
      }
      if (!matchesSchema(item, itemSchema)) return false;
    }
  }
  return true;
}

/** A schema-valid answer: a plain keyword search for the sentence, plus any forced properties. */
function buildStructured(schema, query, forced) {
  const value = emptyValue(schema);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    if ('keywords' in value) value.keywords = query;
    if ('explanation' in value) value.explanation = `Films matching "${query}".`;
    Object.assign(value, forced ?? {});
  }
  return value;
}

async function handleStructured(request, response) {
  const startedAt = Date.now();
  const answer = next;
  next = { mode: 'normal' };
  callTimes.push(startedAt);
  callTimes = callTimes.filter((time) => startedAt - time < MINUTE);

  const finish = (status, body, headers) => {
    send(response, status, body, headers);
    last = { ...last, status, mode: answer.mode, durationMs: Date.now() - startedAt };
    log(`POST /api/structured ${status} mode=${answer.mode} durationMs=${last.durationMs}`);
  };

  last = { at: new Date(startedAt).toISOString(), authorized: false };
  if (request.headers.authorization !== `Bearer ${apiKey}`) {
    return finish(401, { error: 'Invalid API key' });
  }
  last.authorized = true;

  const parsed = parseJson(await readBody(request));
  const problem = parsed.ok ? bodyProblem(parsed.value) : 'not JSON';
  if (problem) {
    return finish(400, { error: `Invalid request: ${problem}` });
  }
  const body = parsed.value;
  last = {
    ...last,
    model: body.model ?? null,
    timeoutMs: body.timeoutMs ?? null,
    hasSystem: typeof body.system === 'string',
    schemaProperties: Object.keys(body.schema.properties ?? {}),
  };

  switch (answer.mode) {
    case 'rate_limited': {
      const seconds = answer.retryAfter ?? 2;
      pausedUntil = Date.now() + seconds * 1000;
      return finish(429, { error: 'Rate limit exceeded' }, { 'Retry-After': String(seconds) });
    }
    case 'unavailable':
      return finish(502, { error: 'Model failed' });
    case 'timeout':
      return finish(504, { error: 'Model timed out' });
    case 'malformed':
      return finish(200, '{"structured": {"keywords": ');
    case 'slow':
      await new Promise((resolve) => setTimeout(resolve, answer.delayMs ?? 5000));
      break;
    default:
      break;
  }

  const structured = buildStructured(body.schema, readQuery(body.prompt), answer.structured);
  if (!matchesSchema(structured, body.schema)) {
    return finish(502, { error: 'Stub answer does not match the schema' });
  }
  return finish(200, { structured, durationMs: Date.now() - startedAt, model: body.model });
}

async function handleControl(request, response) {
  const parsed = parseJson(await readBody(request));
  const value = parsed.ok ? parsed.value : null;
  if (typeof value !== 'object' || value === null || !MODES.includes(value.mode)) {
    return send(response, 400, { error: `mode must be one of ${MODES.join(', ')}` });
  }
  next = {
    mode: value.mode,
    delayMs: value.delayMs,
    retryAfter: value.retryAfter,
    structured: value.structured,
  };
  log(`next answer: ${value.mode}`);
  return send(response, 200, { next: next.mode });
}

function controlState() {
  const now = Date.now();
  return {
    calls: callTimes.length,
    callsLastMinute: callTimes.filter((time) => now - time < MINUTE).length,
    pausedUntil,
    next: next.mode,
    last,
  };
}

const server = createServer((request, response) => {
  const route = `${request.method} ${request.url}`;
  const run = async () => {
    switch (route) {
      case 'POST /api/structured':
        return handleStructured(request, response);
      case 'POST /__control':
        return handleControl(request, response);
      case 'GET /__control':
        return send(response, 200, controlState());
      case 'POST /__control/reset':
        next = { mode: 'normal' };
        callTimes = [];
        pausedUntil = 0;
        last = null;
        return send(response, 200, { next: 'normal' });
      case 'GET /__health':
        return send(response, 200, { status: 'ok' });
      default:
        return send(response, 404, { error: 'Not found' });
    }
  };
  run().catch((error) => {
    log(`error on ${request.method} ${request.url}: ${error.name}`);
    if (!response.headersSent) send(response, 500, { error: 'Stub failure' });
  });
});

server.listen(port, '127.0.0.1', () => log(`listening on http://127.0.0.1:${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
