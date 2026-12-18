import { isAbsolute, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './app-config.js';
import { PACKAGE_ROOT } from './package-root.js';

describe('loadConfig', () => {
  it('starts with no variables set, using safe defaults', () => {
    const config = loadConfig({});

    expect(config).toEqual({
      nodeEnv: 'development',
      host: '0.0.0.0',
      port: 4100,
      dataDir: join(PACKAGE_ROOT, 'data'),
      webDist: null,
      cookieSecure: false,
      trustProxy: false,
      ai: null,
      adminPassword: null,
      adminPasswordPublic: false,
      registrationEnabled: true,
      posters: 'remote',
      logLevel: 'info',
      rateLimitDisabled: false,
      seedOnStart: true,
      version: '0.0.0-dev',
      gitSha: 'unknown',
      buildTime: null,
    });
  });

  it('resolves relative directories against the package root and keeps absolute ones', () => {
    const absolute = join(PACKAGE_ROOT, 'elsewhere');

    const config = loadConfig({ DATA_DIR: absolute, WEB_DIST: '../web/dist' });

    expect(config.dataDir).toBe(absolute);
    expect(isAbsolute(config.webDist ?? '')).toBe(true);
    expect(config.webDist).toBe(join(PACKAGE_ROOT, '..', 'web', 'dist'));
  });

  it('treats empty strings as unset', () => {
    const config = loadConfig({ PORT: '', AI_API_URL: '', AI_API_KEY: '', COOKIE_SECURE: '' });

    expect(config.port).toBe(4100);
    expect(config.ai).toBeNull();
    expect(config.cookieSecure).toBe(false);
  });

  describe('boolean flags', () => {
    it.each([
      ['true', true],
      ['TRUE', true],
      ['1', true],
      ['false', false],
      ['False', false],
      ['0', false],
    ])('parses %s as %s', (raw, expected) => {
      expect(loadConfig({ COOKIE_SECURE: raw }).cookieSecure).toBe(expected);
      expect(loadConfig({ REGISTRATION_ENABLED: raw }).registrationEnabled).toBe(expected);
    });

    it.each(['yes', 'no', 'on', 'off', '2', 'truthy'])('rejects %s', (raw) => {
      expect(() => loadConfig({ RATE_LIMIT_DISABLED: raw })).toThrow(
        'Invalid environment variables: RATE_LIMIT_DISABLED',
      );
    });
  });

  describe('AI endpoint', () => {
    it('accepts a plain http URL with an IP address and a port', () => {
      const config = loadConfig({ AI_API_URL: 'http://10.0.0.12:8080', AI_API_KEY: 'k' });

      expect(config.ai).toEqual({ url: 'http://10.0.0.12:8080', apiKey: 'k' });
    });

    it('accepts an https URL with a host name', () => {
      const config = loadConfig({ AI_API_URL: 'https://ai.example.com/', AI_API_KEY: 'k' });

      expect(config.ai?.url).toBe('https://ai.example.com/');
    });

    it('rejects other protocols', () => {
      expect(() => loadConfig({ AI_API_URL: 'ftp://10.0.0.12', AI_API_KEY: 'k' })).toThrow(
        'AI_API_URL',
      );
    });

    it('requires the URL and the key together', () => {
      expect(() => loadConfig({ AI_API_URL: 'http://10.0.0.12:8080' })).toThrow(
        'Invalid environment variables: AI_API_KEY',
      );
      expect(() => loadConfig({ AI_API_KEY: 'k' })).toThrow(
        'Invalid environment variables: AI_API_URL',
      );
    });
  });

  it('requires ADMIN_PASSWORD to be at least 12 characters when set', () => {
    expect(() => loadConfig({ ADMIN_PASSWORD: 'short' })).toThrow('ADMIN_PASSWORD');
    expect(loadConfig({ ADMIN_PASSWORD: 'long enough pw' }).adminPassword).toBe('long enough pw');
  });

  it('lists every invalid variable by name and never echoes a value', () => {
    const secret = 'not-a-url-but-a-secret';

    let message = '';
    try {
      loadConfig({ PORT: 'eighty', POSTERS: 'cats', AI_API_URL: secret, AI_API_KEY: 'k' });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toBe('Invalid environment variables: PORT, AI_API_URL, POSTERS');
    expect(message).not.toContain(secret);
  });
});
