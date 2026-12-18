// Contract test of HttpAiClient against a local stub of `POST /api/structured`.
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiError } from '../../src/modules/search/ai/ai-client.js';
import { HttpAiClient, parseRetryAfter } from '../../src/modules/search/ai/http-ai-client.js';
import { startAiStub, structuredReply, type AiStub } from './ai-stub.js';
import { captureLogs, type CapturedLogs } from './capture-logs.js';

const API_KEY = 'contract-test-key-5f2c9a';
const REQUEST = {
  prompt: 'Genre slugs: ...\n<query>90s sci-fi</query>',
  system: 'You turn a request for films into search filters.',
  schema: { type: 'object', properties: { keywords: { type: 'string' } } },
};

/** Runs the call and returns the AiError it must fail with. */
async function failure(promise: Promise<unknown>): Promise<AiError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AiError);
  return error as AiError;
}

/** A local port with nothing listening on it. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe('HttpAiClient against a stub of /api/structured', () => {
  let stub: AiStub;
  let client: HttpAiClient;
  let logs: CapturedLogs;

  beforeAll(async () => {
    stub = await startAiStub();
    client = new HttpAiClient({ url: stub.url, apiKey: API_KEY, requestTimeoutMs: 300 });
  });

  afterAll(async () => {
    await stub.close();
  });

  beforeEach(() => {
    stub.requests.length = 0;
    logs = captureLogs();
  });

  afterEach(() => {
    logs.stop();
    // Whatever happened, neither the key nor the address may reach the logs.
    expect(logs.text()).not.toContain(API_KEY);
    expect(logs.text()).not.toContain(String(stub.port));
  });

  it('posts the prompt, system, schema, model haiku and timeoutMs 60000 with the key', async () => {
    const structured = { keywords: '', genres: ['science-fiction'] };
    stub.reply(() => structuredReply(structured));

    const response = await client.structured(REQUEST);

    expect(response).toEqual({ structured, durationMs: 9876, model: 'haiku' });
    expect(stub.requests).toHaveLength(1);
    const [received] = stub.requests;
    expect(received).toMatchObject({ method: 'POST', url: '/api/structured' });
    expect(received!.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(received!.headers['content-type']).toBe('application/json');
    expect(JSON.parse(received!.body)).toEqual({ ...REQUEST, model: 'haiku', timeoutMs: 60_000 });
    expect(logs.lines).toEqual([
      expect.stringMatching(/^log AI call succeeded: status=200 durationMs=\d+ AiClient$/),
    ]);
  });

  it('leaves out an absent system text and passes an explicit model and timeout', async () => {
    stub.reply(() => structuredReply({}));

    await client.structured({ prompt: 'p', schema: {}, model: 'sonnet', timeoutMs: 1000 });

    expect(JSON.parse(stub.requests[0]!.body)).toEqual({
      prompt: 'p',
      schema: {},
      model: 'sonnet',
      timeoutMs: 1000,
    });
  });

  it('keeps a path prefix of AI_API_URL and ignores a trailing slash', async () => {
    stub.reply(() => structuredReply({}));
    const prefixed = new HttpAiClient({ url: `${stub.url}/ai/`, apiKey: API_KEY });

    await prefixed.structured(REQUEST);

    expect(stub.requests[0]!.url).toBe('/ai/api/structured');
  });

  it('fills in durationMs and model when the envelope lacks them', async () => {
    stub.reply(() => ({ status: 200, body: { structured: { keywords: 'x' } } }));

    const response = await client.structured(REQUEST);

    expect(response).toEqual({
      structured: { keywords: 'x' },
      durationMs: expect.any(Number),
      model: 'haiku',
    });
  });

  it.each([
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [404, 'unavailable'],
    [500, 'unavailable'],
    [502, 'unavailable'],
    [503, 'unavailable'],
    [504, 'timeout'],
  ] as const)('maps status %i to %s', async (status, kind) => {
    stub.reply(() => ({ status, body: { error: `upstream says ${API_KEY}` } }));

    const error = await failure(client.structured(REQUEST));

    expect(error).toMatchObject({ kind, status, retryAfterSeconds: undefined });
    expect(error.message).toBe(`AI request failed: ${kind}`);
    expect(logs.lines).toEqual([
      expect.stringMatching(
        new RegExp(`^warn AI call failed: kind=${kind} status=${status} durationMs=\\d+ AiClient$`),
      ),
    ]);
  });

  it('maps 429 to rate_limited and carries Retry-After', async () => {
    stub.reply(() => ({ status: 429, headers: { 'Retry-After': '17' }, body: { error: 'slow' } }));

    expect(await failure(client.structured(REQUEST))).toMatchObject({
      kind: 'rate_limited',
      status: 429,
      retryAfterSeconds: 17,
    });
  });

  it('maps 429 without Retry-After to rate_limited without a delay', async () => {
    stub.reply(() => ({ status: 429, body: { error: 'slow' } }));

    expect(await failure(client.structured(REQUEST))).toMatchObject({
      kind: 'rate_limited',
      retryAfterSeconds: undefined,
    });
  });

  it.each([
    ['not JSON', 'Internal <html> error'],
    ['JSON without structured', JSON.stringify({ result: {} })],
    ['structured null', JSON.stringify({ structured: null })],
    ['a JSON string', JSON.stringify('structured')],
  ])('maps a 200 with %s to invalid_output', async (_label, body) => {
    stub.reply(() => ({ status: 200, body }));

    expect(await failure(client.structured(REQUEST))).toMatchObject({
      kind: 'invalid_output',
      status: 200,
    });
  });

  it('gives up on a hung connection after its own timeout', async () => {
    stub.reply(() => 'hang');
    const startedAt = Date.now();

    const error = await failure(client.structured(REQUEST));

    expect(error.kind).toBe('timeout');
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });

  it("reports the caller's abort (shutdown) as unavailable, not as a timeout", async () => {
    stub.reply(() => 'hang');
    const controller = new AbortController();

    const pending = client.structured(REQUEST, controller.signal);
    setTimeout(() => controller.abort(), 20);

    expect((await failure(pending)).kind).toBe('unavailable');
    expect(logs.lines).toEqual([
      expect.stringMatching(/^warn AI call failed: kind=unavailable status=- durationMs=\d+ /),
    ]);
  });

  it('maps a refused connection to unavailable, without the address in the error', async () => {
    const port = await closedPort();
    const offline = new HttpAiClient({ url: `http://127.0.0.1:${port}`, apiKey: API_KEY });

    const error = await failure(offline.structured(REQUEST));

    expect(error).toMatchObject({ kind: 'unavailable', status: undefined });
    expect(JSON.stringify(error) + error.message + String(error.stack)).not.toContain(String(port));
    expect(logs.text()).not.toContain(String(port));
  });

  it('does not show the key when the client itself is printed or serialised', () => {
    expect(JSON.stringify(client)).not.toContain(API_KEY);
    expect(String(Object.values(client))).not.toContain(API_KEY);
  });
});

describe('parseRetryAfter', () => {
  const now = Date.UTC(2026, 11, 18, 12, 0, 0);

  it.each([
    ['17', 17],
    [' 0 ', 1],
    ['999999', 86_400],
    [new Date(now + 90_500).toUTCString(), 90],
    [new Date(now - 5000).toUTCString(), 1],
    ['soon', undefined],
    ['', undefined],
  ])('%j -> %j', (value, expected) => {
    expect(parseRetryAfter(value, now)).toBe(expected);
  });

  it('is undefined without a header', () => {
    expect(parseRetryAfter(null, now)).toBeUndefined();
  });
});
