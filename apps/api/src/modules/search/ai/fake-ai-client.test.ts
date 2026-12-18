import { describe, expect, it } from 'vitest';
import { normaliseAiOutput } from '../interpret/normalise-ai-output.js';
import { buildAiRequest } from '../interpret/prompt.js';
import { interpretRules } from '../interpret/rule-based-interpreter.js';
import { AiError } from './ai-client.js';
import { FakeAiClient } from './fake-ai-client.js';

const context = { currentYear: 2026, languages: ['English', 'French'], yearRange: null };
const client = new FakeAiClient(() => context, { delayMs: 0 });
const ask = (query: string, signal?: AbortSignal) =>
  client.structured(buildAiRequest(query, context), signal);

describe('FakeAiClient', () => {
  it('answers with the endpoint envelope, built by the rule-based interpreter', async () => {
    const response = await ask('90s sci-fi under two hours');

    expect(response).toEqual({
      structured: {
        keywords: '',
        genres: ['science-fiction'],
        people: [],
        yearFrom: 1990,
        yearTo: 1999,
        runtimeMin: null,
        runtimeMax: 120,
        minRating: null,
        language: null,
        sort: null,
        explanation: 'Science Fiction films from 1990 to 1999 under 120 minutes',
      },
      durationMs: expect.any(Number),
      model: 'fake',
    });
  });

  it.each([
    ['highly rated french rom-coms from the 2000s, newest first'],
    ['films about space between 90 and 120 minutes'],
    ['a < b & c > d'],
  ])('round-trips through the output check unchanged: %s', async (query) => {
    const { structured } = await ask(query);
    const findPerson = () => null;

    expect(normaliseAiOutput(structured, { ...context, findPerson })).toEqual(
      interpretRules(query, context),
    );
  });

  it.each([
    ['#timeout', 'timeout'],
    ['#unavailable', 'unavailable'],
    ['#busy', 'rate_limited'],
  ])('fails with %s', async (token, kind) => {
    const failure = await ask(`90s sci-fi ${token}`).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AiError);
    expect(failure).toMatchObject({ kind });
  });

  it('asks to wait 30 seconds when busy', async () => {
    await expect(ask('#busy')).rejects.toMatchObject({ retryAfterSeconds: 30 });
  });

  it('answers something that is not an interpretation with #invalid', async () => {
    const { structured } = await ask('#INVALID westerns');

    expect(normaliseAiOutput(structured, { ...context, findPerson: () => null })).toBeNull();
  });

  it('waits longer with #slow (still pending when aborted after 100 ms)', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);

    await expect(ask('#slow westerns', controller.signal)).rejects.toMatchObject({
      kind: 'unavailable',
    });
  });

  it('reports an abort (shutdown) as unavailable, as HttpAiClient does', async () => {
    const slow = new FakeAiClient(() => context, { delayMs: 10_000 });
    const controller = new AbortController();

    const pending = slow.structured(buildAiRequest('anything', context), controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
