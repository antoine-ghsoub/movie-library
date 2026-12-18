import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { EXPECTED_CSP } from './expected-csp.js';

const INDEX_HTML =
  '<!doctype html><title>Fixture SPA</title><script src="/theme-init.js"></script>';
const THEME_INIT = "document.documentElement.dataset.theme = 'dark';";
const APP_JS = `export const answer = ${JSON.stringify('x'.repeat(2000))};`;
const APP_JS_BR = brotliCompressSync(APP_JS);
const APP_JS_GZ = gzipSync(APP_JS);
const SECRET = 'outside the web root';

const HTML = 'text/html,application/xhtml+xml';
const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * A built SPA like Vite's output (plus precompressed copies), inside a directory that also holds
 * a file the app must never serve.
 */
function createFixture(): { dir: string; webDist: string } {
  const dir = mkdtempSync(join(tmpdir(), 'movielib-web-'));
  const webDist = join(dir, 'web');
  mkdirSync(join(webDist, 'assets'), { recursive: true });
  writeFileSync(join(webDist, 'index.html'), INDEX_HTML);
  writeFileSync(join(webDist, 'theme-init.js'), THEME_INIT);
  writeFileSync(join(webDist, 'assets', 'app-abc123.js'), APP_JS);
  writeFileSync(join(webDist, 'assets', 'app-abc123.js.br'), APP_JS_BR);
  writeFileSync(join(webDist, 'assets', 'app-abc123.js.gz'), APP_JS_GZ);
  writeFileSync(join(webDist, '.env'), SECRET);
  writeFileSync(join(dir, 'secret.txt'), SECRET);
  return { dir, webDist };
}

/** Sends `path` exactly as written: supertest would normalise `..` segments away. */
function rawGet(server: http.Server, path: string): Promise<{ status: number; body: string }> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path, headers: { Accept: HTML }, agent: false }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on('error', reject);
  });
}

function expectProblem404(response: request.Response): void {
  expect(response.status).toBe(404);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(response.body).toMatchObject({ status: 404, title: 'Not Found' });
}

describe('static SPA serving (WEB_DIST set)', () => {
  let t: TestApp;
  let fixture: { dir: string; webDist: string };

  beforeAll(async () => {
    fixture = createFixture();
    t = await createTestApp({ env: { WEB_DIST: fixture.webDist } });
    // A real listener, for rawGet; supertest uses it too.
    await new Promise<void>((resolve) => t.http.listen(0, '127.0.0.1', resolve));
  });

  afterAll(async () => {
    await t.close();
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  describe('files', () => {
    it('serves index.html at the root, revalidated on every use, under the CSP', async () => {
      const response = await request(t.http).get('/').set('Accept', HTML).expect(200);

      expect(response.text).toBe(INDEX_HTML);
      expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(response.headers['cache-control']).toBe('no-cache');
      expect(response.headers['content-security-policy']).toBe(EXPECTED_CSP);
      expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('serves root files such as theme-init.js with no-cache', async () => {
      const response = await request(t.http).get('/theme-init.js').expect(200);

      expect(response.text).toBe(THEME_INIT);
      expect(response.headers['content-type']).toBe('text/javascript; charset=utf-8');
      expect(response.headers['cache-control']).toBe('no-cache');
      // No compressed copies exist, so the representation never varies.
      expect(response.headers['vary']).toBeUndefined();
      expect(response.headers['content-encoding']).toBeUndefined();
    });

    it('caches hashed files under /assets/ for a year, as immutable', async () => {
      const response = await request(t.http)
        .get('/assets/app-abc123.js')
        .set('Accept-Encoding', 'identity')
        .expect(200);

      expect(response.headers['cache-control']).toBe(IMMUTABLE);
    });

    it('answers a conditional request with 304', async () => {
      const first = await request(t.http).get('/theme-init.js').expect(200);

      await request(t.http)
        .get('/theme-init.js')
        .set('If-None-Match', first.headers['etag'] as string)
        .expect(304);
    });
  });

  describe('precompressed copies', () => {
    it.each([
      ['gzip, deflate, br, zstd', 'br', APP_JS_BR.length],
      ['br', 'br', APP_JS_BR.length],
      ['gzip', 'gzip', APP_JS_GZ.length],
      ['br;q=0, gzip', 'gzip', APP_JS_GZ.length],
    ])('Accept-Encoding "%s" gets %s', async (acceptEncoding, coding, length) => {
      const response = await request(t.http)
        .get('/assets/app-abc123.js')
        .set('Accept-Encoding', acceptEncoding)
        .expect(200);

      expect(response.headers['content-encoding']).toBe(coding);
      expect(response.headers['content-length']).toBe(String(length));
      // The type of the original file, not of the .br/.gz copy.
      expect(response.headers['content-type']).toBe('text/javascript; charset=utf-8');
      expect(response.headers['vary']).toBe('Accept-Encoding');
      expect(response.headers['cache-control']).toBe(IMMUTABLE);
      // supertest decodes gzip and br, so the body is the original file again.
      expect(response.text).toBe(APP_JS);
    });

    it.each([['identity'], ['']])(
      'Accept-Encoding "%s" gets the original bytes, still with Vary',
      async (acceptEncoding) => {
        const response = await request(t.http)
          .get('/assets/app-abc123.js')
          .set('Accept-Encoding', acceptEncoding)
          .expect(200);

        expect(response.headers['content-encoding']).toBeUndefined();
        expect(response.headers['content-length']).toBe(String(Buffer.byteLength(APP_JS)));
        expect(response.headers['vary']).toBe('Accept-Encoding');
        expect(response.text).toBe(APP_JS);
      },
    );

    it('answers HEAD with the headers of the GET and no body', async () => {
      const response = await request(t.http)
        .head('/assets/app-abc123.js')
        .set('Accept-Encoding', 'br')
        .expect(200);

      expect(response.headers['content-encoding']).toBe('br');
      expect(response.headers['content-length']).toBe(String(APP_JS_BR.length));
      expect(response.headers['content-type']).toBe('text/javascript; charset=utf-8');
      expect(response.text ?? '').toBe('');
    });
  });

  describe('history fallback', () => {
    it.each([['/movies/42'], ['/admin/users'], ['/watchlist/']])(
      'answers the SPA route %s with index.html',
      async (path) => {
        const response = await request(t.http).get(path).set('Accept', HTML).expect(200);

        expect(response.text).toBe(INDEX_HTML);
        expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
        expect(response.headers['cache-control']).toBe('no-cache');
      },
    );

    it('answers HEAD too', async () => {
      const response = await request(t.http).head('/movies/42').set('Accept', HTML).expect(200);

      expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    });

    it('does not answer a client that does not accept HTML', async () => {
      const response = await request(t.http).get('/movies/42').set('Accept', 'application/json');

      expectProblem404(response);
    });

    it('does not answer other methods', async () => {
      const response = await request(t.http).post('/movies/42').set('Accept', HTML);

      expectProblem404(response);
    });
  });

  describe('missing files and API paths', () => {
    it.each([['/assets/missing.js'], ['/missing.png'], ['/favicon.ico']])(
      'answers a missing file %s with a problem+json 404, not index.html',
      async (path) => {
        const response = await request(t.http).get(path).set('Accept', HTML);

        expectProblem404(response);
        expect(response.body.instance).toBe(path);
      },
    );

    it.each([['/api/v1/nope'], ['/api/v1'], ['/api/v2/movies'], ['/api']])(
      'answers the unknown API path %s with a problem+json 404, even to a browser',
      async (path) => {
        const response = await request(t.http).get(path).set('Accept', HTML);

        expectProblem404(response);
      },
    );

    it('leaves the probes and the API docs to the API', async () => {
      const health = await request(t.http).get('/health').set('Accept', HTML).expect(200);
      expect(health.body).toMatchObject({ status: 'ok' });

      const docs = await request(t.http).get('/docs').set('Accept', HTML).expect(200);
      expect(docs.text).toContain('swagger-ui');
      await request(t.http).get('/docs/openapi.json').expect(200).expect('Content-Type', /json/);
    });
  });

  describe('path traversal', () => {
    it.each([
      ['/../secret.txt'],
      ['/assets/../../secret.txt'],
      ['/..%2fsecret.txt'],
      ['/..%2Fsecret.txt'],
      ['/assets/..%2f..%2fsecret.txt'],
      ['/%2e%2e/secret.txt'],
      ['/%2e%2e%2fsecret.txt'],
      ['/..%5csecret.txt'],
      ['/.env'],
      ['/%2eenv'],
    ])('never serves anything outside the web root or hidden: %s', async (path) => {
      const response = await rawGet(t.http, path);

      expect(response.status).toBe(404);
      expect(response.body).not.toContain(SECRET);
      expect(response.body).not.toContain('<title>');
    });
  });
});

describe('without WEB_DIST (development, tests)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('answers non-API paths with a problem+json 404', async () => {
    expectProblem404(await request(t.http).get('/').set('Accept', HTML));
    expectProblem404(await request(t.http).get('/movies/42').set('Accept', HTML));
    expectProblem404(await request(t.http).get('/assets/app.js'));
  });

  it('still serves the API', async () => {
    await request(t.http).get('/health').expect(200);
    await request(t.http).get('/docs').expect(200);
  });
});

describe('with a WEB_DIST that has no index.html', () => {
  let t: TestApp;
  let emptyDir: string;

  beforeAll(async () => {
    emptyDir = mkdtempSync(join(tmpdir(), 'movielib-web-'));
    writeFileSync(join(emptyDir, 'theme-init.js'), THEME_INIT);
    t = await createTestApp({ env: { WEB_DIST: emptyDir } });
  });

  afterAll(async () => {
    await t.close();
    rmSync(emptyDir, { recursive: true, force: true });
  });

  it('runs the API alone and serves no files', async () => {
    expectProblem404(await request(t.http).get('/').set('Accept', HTML));
    expectProblem404(await request(t.http).get('/theme-init.js'));
    await request(t.http).get('/health').expect(200);
  });
});
