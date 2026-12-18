// A local stand-in for the AI endpoint (`POST /api/structured`) on 127.0.0.1, for the contract
// test of HttpAiClient and the live-mode tests. It records every request and answers with
// whatever the test's handler returns.
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ReceivedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

/** A reply, or `hang` to accept the request and never answer. */
export type StubReply =
  | {
      status: number;
      headers?: Record<string, string>;
      /** Sent as JSON, or as is when it is a string. */
      body?: unknown;
    }
  | 'hang';

export interface AiStub {
  /** Base URL, as AI_API_URL: `http://127.0.0.1:<port>`. */
  url: string;
  port: number;
  requests: ReceivedRequest[];
  reply(handler: (request: ReceivedRequest) => StubReply): void;
  close(): Promise<void>;
}

/** A 200 envelope around `structured`, as the endpoint sends it. */
export function structuredReply(structured: unknown): StubReply {
  return { status: 200, body: { structured, durationMs: 9876, model: 'haiku' } };
}

export async function startAiStub(): Promise<AiStub> {
  const requests: ReceivedRequest[] = [];
  let handler: (request: ReceivedRequest) => StubReply = () => ({ status: 500 });

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const received: ReceivedRequest = {
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(received);
      const reply = handler(received);
      if (reply === 'hang') {
        return;
      }
      response.writeHead(reply.status, { 'Content-Type': 'application/json', ...reply.headers });
      response.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {}));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    requests,
    reply(next) {
      handler = next;
    },
    close() {
      // Hung requests keep their sockets open; close them so the server can stop.
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
