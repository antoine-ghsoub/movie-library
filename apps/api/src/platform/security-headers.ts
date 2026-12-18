import type { RequestHandler } from 'express';
import helmet from 'helmet';
import { POSTER_HOSTS } from '../common/domain.js';
import type { AppConfig } from '../config/app-config.js';

/**
 * Content-Security-Policy for everything the app serves: the SPA, the API and Swagger UI.
 *
 * Swagger UI at /docs needs nothing more: @nestjs/swagger loads its init code from a file
 * (swagger-ui-init.js) rather than an inline script, its inline <style> blocks are covered by
 * style-src below, and "Try it out" calls this origin (checked in a browser, no violations).
 * A test fails if the /docs page ever gains an inline script.
 */
const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  // The SPA has no inline scripts: its theme bootstrap is the external /theme-init.js.
  'script-src': ["'self'"],
  // React `style` attributes and Radix UI's popover positioning write inline styles.
  'style-src': ["'self'", "'unsafe-inline'"],
  // Posters are hotlinked from Wikimedia: the same hosts a poster URL is validated against.
  'img-src': ["'self'", 'data:', ...POSTER_HOSTS.map((host) => `https://${host}`)],
  'font-src': ["'self'"],
  'connect-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};

/**
 * Security headers for plain HTTP, the way the app is deployed. COOP and Origin-Agent-Cluster
 * are left out: browsers ignore them on a non-secure origin and warn in the console about it.
 * When HTTPS terminates in front of the app (COOKIE_SECURE=true), HSTS and
 * upgrade-insecure-requests are added.
 */
export function createSecurityHeaders(config: AppConfig): RequestHandler {
  const behindHttps = config.cookieSecure;
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: behindHttps
        ? { ...CSP_DIRECTIVES, 'upgrade-insecure-requests': [] }
        : CSP_DIRECTIVES,
    },
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    // Only for this host: the parent domain's other subdomains are not ours to pin to HTTPS.
    strictTransportSecurity: behindHttps ? { includeSubDomains: false } : false,
    xFrameOptions: { action: 'deny' },
  });
}
