import { existsSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import net from 'node:net';
import { join } from 'node:path';
import { Controller, Get, Module } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Public } from '../../src/common/auth/access.decorators.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { SERVER_TIMEOUTS } from '../../src/platform/http-server.js';
import { ProbeModule } from '../common/probe.module.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

describe('request bodies', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ imports: [ProbeModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  it('rejects a JSON body over 100 kB with a 413 problem', async () => {
    const response = await request(t.http)
      .post('/api/v1/probe/validate')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ title: 'x', padding: 'a'.repeat(101 * 1024) }))
      .expect(413);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({
      status: 413,
      title: 'Payload Too Large',
      instance: '/api/v1/probe/validate',
      requestId: response.headers['x-request-id'],
    });
  });

  it('accepts a body just under the limit', async () => {
    const items = Array.from({ length: 900 }, () => ({ name: 'n'.repeat(90) }));

    await request(t.http)
      .post('/api/v1/probe/validate')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ title: 'ok', items })
      .expect(200);
  });

  it('rejects malformed JSON with a 400 problem', async () => {
    const response = await request(t.http)
      .post('/api/v1/probe/validate')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'application/json')
      .send('{"title": ')
      .expect(400);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  });

  it('applies the server timeouts', () => {
    expect(t.http.keepAliveTimeout).toBe(SERVER_TIMEOUTS.keepAliveTimeout);
    expect(t.http.headersTimeout).toBe(SERVER_TIMEOUTS.headersTimeout);
    expect(t.http.requestTimeout).toBe(SERVER_TIMEOUTS.requestTimeout);
    expect(t.http.timeout).toBe(0);
  });
});

/** A promise with its resolve function, to let the test decide when the slow handler returns. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

const handlerStarted = deferred();
const releaseHandler = deferred();

@Controller('slow')
class SlowController {
  constructor(private readonly database: DatabaseService) {}

  /** Waits for the test, then reads the database: proves it is still open at that point. */
  @Get()
  @Public()
  async getSlow() {
    handlerStarted.resolve();
    await releaseHandler.promise;
    return { one: this.database.sqlite.prepare('SELECT 1 AS one').pluck().get() };
  }
}

@Module({ controllers: [SlowController] })
class SlowModule {}

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function get(port: number, path: string, agent: http.Agent): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path, agent }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      })
      .on('error', reject);
  });
}

function canConnect(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

describe('graceful shutdown', () => {
  let t: TestApp;
  let port: number;

  beforeAll(async () => {
    t = await createTestApp({ imports: [SlowModule] });
    await new Promise<void>((resolve) => t.http.listen(0, '127.0.0.1', resolve));
    port = (t.http.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await t.close();
  });

  it('closes idle connections, refuses new ones and lets requests in flight finish', async () => {
    // An idle keep-alive connection, parked in its agent after one request.
    const idleAgent = new http.Agent({ keepAlive: true });
    const idleClosed = new Promise<void>((resolve) => {
      idleAgent.once('free', (socket: Socket) => socket.once('close', () => resolve()));
    });
    await get(port, '/health', idleAgent);

    // A request in flight on another keep-alive connection.
    const busyAgent = new http.Agent({ keepAlive: true });
    const inFlight = get(port, '/api/v1/slow', busyAgent);
    await handlerStarted.promise;

    const closed = t.app.close();

    await idleClosed;
    expect(await canConnect(port)).toBe(false);

    releaseHandler.resolve();
    const response = await inFlight;
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ one: 1 });
    // The client is told not to reuse the connection.
    expect(response.headers.connection).toBe('close');

    await closed;
    // The database was checkpointed and closed after the last request: no WAL file is left.
    expect(existsSync(join(t.config.dataDir, 'app.db-wal'))).toBe(false);
    idleAgent.destroy();
    busyAgent.destroy();
  });
});
