import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { EXPECTED_CSP } from './expected-csp.js';

describe('security headers over plain HTTP (the default)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('sets the CSP and the hardening headers on API responses', async () => {
    const response = await request(t.http).get('/health').expect(200);

    expect(response.headers['content-security-policy']).toBe(EXPECTED_CSP);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['cross-origin-resource-policy']).toBe('same-origin');
  });

  it('sets them on error responses too', async () => {
    const response = await request(t.http).get('/api/v1/nope').expect(404);

    expect(response.headers['content-security-policy']).toBe(EXPECTED_CSP);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('leaves out the headers that need HTTPS or a secure origin', async () => {
    const response = await request(t.http).get('/health').expect(200);

    expect(response.headers['strict-transport-security']).toBeUndefined();
    expect(response.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(response.headers['cross-origin-opener-policy']).toBeUndefined();
    expect(response.headers['origin-agent-cluster']).toBeUndefined();
  });

  it('does not advertise Express', async () => {
    const response = await request(t.http).get('/health').expect(200);

    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('serves Swagger UI under the same policy, which works because it has no inline script', async () => {
    const response = await request(t.http).get('/docs').expect(200);

    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.headers['content-security-policy']).toBe(EXPECTED_CSP);
    // If a future @nestjs/swagger inlines a script, /docs needs its own, relaxed policy.
    const scripts = [...response.text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes, body] of scripts) {
      expect(attributes).toMatch(/\bsrc=/);
      expect(body?.trim()).toBe('');
    }
    await request(t.http)
      .get('/docs/swagger-ui-init.js')
      .expect(200)
      .expect('Content-Type', /javascript/);
  });
});

describe('security headers behind HTTPS (COOKIE_SECURE=true)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { COOKIE_SECURE: 'true' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('adds HSTS for this host and upgrade-insecure-requests', async () => {
    const response = await request(t.http).get('/health').expect(200);

    expect(response.headers['strict-transport-security']).toBe('max-age=31536000');
    expect(response.headers['content-security-policy']).toBe(
      `${EXPECTED_CSP};upgrade-insecure-requests`,
    );
  });
});
