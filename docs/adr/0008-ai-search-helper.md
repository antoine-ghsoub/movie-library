# 0008. AI search as an optional server-side helper with a rule-based fallback

Status: Accepted

Date: 2026-12-18

## Context

The app has one AI feature: "Ask AI" turns a sentence such as "90s sci-fi under two hours" into
catalog filters. The reviewer's server provides one AI endpoint (`POST {AI_API_URL}/api/structured`)
with a key that allows 1 request at a time, 10 a minute and 300 a day, and answers 429 above
that. A call takes about 10 seconds. The endpoint is not reachable from development machines or
CI. The feature must be for signed-in users only, and the key must never reach a browser or a
log.

## Decision

`POST /api/v1/search/interpret` (member and above) returns
`{ filters, explanation, source: 'ai' | 'fallback', notice }`. The SPA then calls the normal
`GET /api/v1/movies` with those filters, so model output reaches SQL only through the same
validated query as a human's choice. Everything is in
[search.service.ts](../../apps/api/src/modules/search/search.service.ts):

- **Modes** ([ai-mode.ts](../../apps/api/src/modules/search/ai/ai-mode.ts)): `live` when
  `AI_API_URL` and `AI_API_KEY` are set; otherwise `fake` outside production (a deterministic
  stand-in that runs the whole path) or `disabled` in production (every answer is the fallback
  with notice `ai_disabled`). `/ready` reports the mode.
- **One call at a time**: an in-process serial queue with at most 3 waiting and a 10-second wait
  limit ([serial-queue.ts](../../apps/api/src/modules/search/limits/serial-queue.ts)).
- **Quotas below the key's**: 6 calls a minute and 250 a day for the server; 3 a minute and 20 a
  day per account, and the same again per client address across all its accounts, so
  registering more accounts from one place buys nothing (sliding windows). The address is the
  client IP, an IPv6 client by its /64
  ([address-key.ts](../../apps/api/src/modules/search/limits/address-key.ts)). A demo account's
  quota is kept per account and address, because its password is public. Over a caller quota
  the API answers 429 with `Retry-After`; that is the only error a caller sees. A caller is
  charged only when the AI produced the answer. The HTTP layer adds 10 requests a minute per IP.
- **Cache**: successful AI answers, 200 entries, 24 hours, keyed by the normalised sentence.
  Identical questions in flight at the same time share one call. The demo reset clears it,
  because the reset gives every person a new id.
- **Fallback**: any failure (timeout, unreachable, 401/403 from the endpoint, 429, invalid
  output, queue full) answers 200 with the rule-based interpretation
  ([rule-based-interpreter.ts](../../apps/api/src/modules/search/interpret/rule-based-interpreter.ts))
  and a notice (`ai_timeout`, `ai_unavailable`, `ai_busy`, `ai_invalid`, `ai_disabled`). An
  upstream 429 pauses all calls for its `Retry-After` (60 s without one) and is not retried.
  Every `ai_busy` answer carries `Retry-After`. The rule-based interpreter keeps years and
  runtimes inside the bounds `GET /movies` accepts, so a fallback never produces a filter the
  list would refuse.
- **Client** ([http-ai-client.ts](../../apps/api/src/modules/search/ai/http-ai-client.ts)):
  model `haiku`, `timeoutMs` 60,000 sent to the endpoint, our own abort at 70 s, no retries. The
  key is in a private field and only written to the `Authorization` header. Logs carry the
  outcome kind, status and duration, never the URL, headers or reply.

Prompt injection ([prompt.ts](../../apps/api/src/modules/search/interpret/prompt.ts)):

- The sentence is put on one line, `<`, `>` and `&` are escaped, and it is wrapped in
  `<query>` tags it cannot close. The system prompt says the text inside is data, not
  instructions.
- Nothing the model returns is trusted.
  [normalise-ai-output.ts](../../apps/api/src/modules/search/interpret/normalise-ai-output.ts)
  re-validates every field with zod: unknown genres dropped (at most 4), years and runtimes
  clamped to the bounds `GET /movies` accepts and ordered, rating clamped to 1 to 10,
  languages kept only if the catalog has them, keywords cut to 200 characters. The first name
  that matches exactly one person becomes the `person` filter; other names are added to the
  keywords. Keywords then go through the same FTS sanitiser as typed search text; keywords with
  nothing searchable left are dropped, and a `relevance` sort with them.

## Consequences

Good:

- The feature can never break search: the worst case is a plain search with a message.
- The server cannot exceed the key's limits by itself, whatever the traffic.
- The whole path (queue, quotas, cache, validation) runs in tests and in local development
  through the fake client; a contract test runs the HTTP client against a local stub
  ([http-ai-client.test.ts](../../apps/api/test/search/http-ai-client.test.ts)).

Costs:

- Queue, quotas and cache are in memory: per process, lost on restart.
- Visitors from many addresses can still spend the global budget for everyone, and clients
  behind one NAT share one address budget.
- With 3 calls a minute per user and one call at a time server-wide, a busy demo gets
  `ai_busy` answers often.
- A request can take up to about 80 s (10 s in the queue plus the 70 s abort). The server's
  socket timeout is off for that reason ([http-server.ts](../../apps/api/src/platform/http-server.ts)).
- The live path cannot be tested in CI; only the stub contract is.
