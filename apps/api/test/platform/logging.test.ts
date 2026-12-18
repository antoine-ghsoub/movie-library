import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import type { Logger } from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PASSWORD_HASH_OPTIONS } from '../../src/common/auth/password.service.js';
import { APP_CONFIG, loadConfig } from '../../src/config/app-config.js';
import { DatabaseService } from '../../src/db/database.service.js';
import { LOG_DESTINATION, ROOT_LOGGER } from '../../src/platform/logging.js';
import { ProbeModule } from '../common/probe.module.js';
import { loginAs } from '../helpers/agents.js';
import { TEST_HASH_OPTIONS, type TestApp } from '../helpers/create-test-app.js';
import { createUser } from '../helpers/factories.js';

/**
 * createTestApp() with one difference: LOG_DESTINATION is a stream into `lines` (tests log
 * nothing otherwise).
 */
async function createLoggedTestApp(lines: string[]): Promise<TestApp> {
  const dataDir = mkdtempSync(join(tmpdir(), 'movielib-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: dataDir,
    RATE_LIMIT_DISABLED: 'true',
    SEED_ON_START: 'false',
    LOG_LEVEL: 'info',
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule, ProbeModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(PASSWORD_HASH_OPTIONS)
    .useValue(TEST_HASH_OPTIONS)
    .overrideProvider(LOG_DESTINATION)
    .useValue({ write: (line: string) => lines.push(line) })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return {
    app,
    http: app.getHttpServer() as Server,
    db: app.get(DatabaseService).db,
    config,
    async close() {
      await app.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

interface LogLine {
  level: number;
  msg: string;
  reqId?: string;
  req?: Record<string, unknown>;
  res?: Record<string, unknown>;
  responseTime?: number;
  userId?: number;
  role?: string;
  err?: unknown;
  [key: string]: unknown;
}

describe('request logging', () => {
  const lines: string[] = [];
  let t: TestApp;

  const parsed = (): LogLine[] => lines.map((line) => JSON.parse(line) as LogLine);
  const requestLines = (): LogLine[] =>
    parsed().filter((line) => line.msg === 'request completed' || line.msg === 'request errored');

  /** The request line is written when the response finishes, which can trail the client. */
  async function waitForRequestLines(count: number): Promise<LogLine[]> {
    await vi.waitFor(() => expect(requestLines()).toHaveLength(count));
    return requestLines();
  }

  beforeAll(async () => {
    t = await createLoggedTestApp(lines);
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(() => {
    lines.length = 0;
  });

  it('writes one JSON line per request with the response request ID and the path only', async () => {
    const response = await request(t.http)
      .get('/api/v1/probe/public?email=someone%40example.com')
      .expect(200);

    const [line] = await waitForRequestLines(1);
    expect(line).toMatchObject({
      level: 30,
      msg: 'request completed',
      reqId: response.headers['x-request-id'],
      req: { method: 'GET', url: '/api/v1/probe/public' },
      res: { statusCode: 200 },
      responseTime: expect.any(Number),
    });
    expect(line?.time).toEqual(expect.stringMatching(/^\d{4}-\d\d-\d\dT/));
    expect(line?.userId).toBeUndefined();
    expect(lines.join('')).not.toContain('example.com');
  });

  it('reuses a well-formed incoming X-Request-Id', async () => {
    await request(t.http).get('/api/v1/probe/public').set('X-Request-Id', 'trace-42').expect(200);

    const [line] = await waitForRequestLines(1);
    expect(line?.reqId).toBe('trace-42');
  });

  it('adds the user id and role of a signed-in user', async () => {
    const user = createUser(t.db, { role: 'editor' });

    await loginAs(t, user).get('/api/v1/probe/member').expect(200);

    const [line] = await waitForRequestLines(1);
    expect(line).toMatchObject({ userId: user.id, role: 'editor', res: { statusCode: 200 } });
  });

  it('logs unknown paths and client errors at info', async () => {
    await request(t.http).get('/api/v1/nope').expect(404);
    await request(t.http).get('/missing.png').expect(404);

    const logged = await waitForRequestLines(2);
    expect(logged.map((line) => [line.level, line.res?.statusCode, line.req?.url])).toEqual([
      [30, 404, '/api/v1/nope'],
      [30, 404, '/missing.png'],
    ]);
  });

  it('logs server errors at error level, without a made-up stack trace', async () => {
    await request(t.http).get('/api/v1/probe/crash').expect(500);

    const [line] = await waitForRequestLines(1);
    expect(line).toMatchObject({ level: 50, msg: 'request errored', res: { statusCode: 500 } });
    expect(line?.err).toBeUndefined();
    expect(lines.join('')).not.toContain('secret internals');
  });

  it('does not log the probes or the API docs', async () => {
    await request(t.http).get('/health').expect(200);
    await request(t.http).get('/ready').expect(200);
    await request(t.http).get('/docs').expect(200);
    await request(t.http).get('/docs/swagger-ui-init.js').expect(200);
    // A logged request afterwards, so that the test also waits for any line the others wrote.
    await request(t.http).get('/api/v1/probe/public').expect(200);

    const logged = await waitForRequestLines(1);
    expect(logged[0]?.req?.url).toBe('/api/v1/probe/public');
  });

  it('never writes cookies, authorization headers or bodies', async () => {
    await request(t.http)
      .post('/api/v1/probe/validate')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', 'sid=cookie-value-1234')
      .set('Authorization', 'Bearer bearer-value-5678')
      .send({ title: 'body-value' })
      .expect(200);

    const [line] = await waitForRequestLines(1);
    expect(line?.req).toEqual({ method: 'POST', url: '/api/v1/probe/validate' });
    const output = lines.join('');
    for (const secret of ['cookie-value-1234', 'bearer-value-5678', 'body-value']) {
      expect(output).not.toContain(secret);
    }
  });

  it('redacts secret fields wherever a log call includes them', () => {
    const logger = t.app.get<Logger>(ROOT_LOGGER);

    logger.info(
      {
        password: 'p1',
        body: { currentPassword: 'p2', newPassword: 'p3', token: 't1' },
        ai: { request: { apiKey: 'k1' } },
        req: { headers: { authorization: 'Bearer a1', cookie: 'sid=c1' } },
        res: { headers: { 'set-cookie': 'sid=c2' } },
      },
      'with secrets',
    );

    const line = parsed().find((entry) => entry.msg === 'with secrets');
    expect(line).toMatchObject({
      password: '[Redacted]',
      body: { currentPassword: '[Redacted]', newPassword: '[Redacted]', token: '[Redacted]' },
      ai: { request: { apiKey: '[Redacted]' } },
      req: { headers: { authorization: '[Redacted]', cookie: '[Redacted]' } },
      res: { headers: { 'set-cookie': '[Redacted]' } },
    });
  });
});
