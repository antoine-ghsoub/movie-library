import { expect, test } from '../support/fixtures';

test.describe('platform', () => {
  test('/health and /ready answer', async ({ request }) => {
    const health = await request.get('/health');
    expect(health.status()).toBe(200);
    expect(await health.json()).toMatchObject({
      status: 'ok',
      version: expect.any(String),
      gitSha: expect.any(String),
      uptimeS: expect.any(Number),
    });

    const ready = await request.get('/ready');
    expect(ready.status()).toBe(200);
    expect(await ready.json()).toMatchObject({ status: 'ready', db: 'ok', seeded: true });
  });

  test('the HTML page carries the security headers for plain HTTP', async ({ request }) => {
    const response = await request.get('/');
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers['content-type']).toMatch(/^text\/html/);

    const csp = headers['content-security-policy'] ?? '';
    for (const directive of [
      "default-src 'self'",
      "script-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ]) {
      expect(csp).toContain(directive);
    }
    // Plain HTTP: upgrading requests or pinning HTTPS would break the site.
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(headers['strict-transport-security']).toBeUndefined();

    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('/docs renders Swagger UI with no CSP violations', async ({ page, pageIssues }) => {
    // Collected in the page itself: the browser reports each blocked script, style or request.
    await page.addInitScript(() => {
      const violations: string[] = [];
      (window as unknown as { cspViolations: string[] }).cspViolations = violations;
      document.addEventListener('securitypolicyviolation', (event) => {
        violations.push(`${event.violatedDirective} blocked ${event.blockedURI}`);
      });
    });

    await page.goto('/docs');
    await expect(page.getByRole('heading', { name: /Movie Library API/ })).toBeVisible();
    // Operations are rendered from the OpenAPI document, fetched by Swagger UI's own script.
    await expect(page.getByText('/api/v1/movies', { exact: true }).first()).toBeVisible();

    const violations = await page.evaluate(
      () => (window as unknown as { cspViolations: string[] }).cspViolations,
    );
    expect(violations).toEqual([]);
    pageIssues.expectNone();
  });
});
