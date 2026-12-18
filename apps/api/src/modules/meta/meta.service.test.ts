import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../config/app-config.js';
import {
  DEMO_EDITOR_EMAIL,
  DEMO_EDITOR_PASSWORD,
  DEMO_MEMBER_EMAIL,
  DEMO_MEMBER_PASSWORD,
} from '../../seed/demo-accounts.js';
import { MetaService } from './meta.service.js';

const AI = { AI_API_URL: 'http://ai.example:8080', AI_API_KEY: 'ai-key-not-for-the-browser' };
const ADMIN_PASSWORD = 'admin-password-for-tests';

function metaFor(env: Record<string, string>) {
  return new MetaService(loadConfig(env)).getMeta();
}

describe('MetaService', () => {
  it('always lists the member and editor demo accounts with their public passwords', () => {
    expect(metaFor({}).demoAccounts).toEqual([
      { role: 'member', email: DEMO_MEMBER_EMAIL, password: DEMO_MEMBER_PASSWORD },
      { role: 'editor', email: DEMO_EDITOR_EMAIL, password: DEMO_EDITOR_PASSWORD },
    ]);
  });

  it.each([
    ['neither flag', {}],
    ['ADMIN_PASSWORD only', { ADMIN_PASSWORD }],
    ['ADMIN_PASSWORD_PUBLIC only', { ADMIN_PASSWORD_PUBLIC: 'true' }],
  ])('does not list the admin with %s', (_label, env: Record<string, string>) => {
    const meta = metaFor(env);
    expect(meta.demoAccounts.map((account) => account.role)).toEqual(['member', 'editor']);
    expect(JSON.stringify(meta)).not.toContain(ADMIN_PASSWORD);
  });

  it('lists the admin with its password when both ADMIN_PASSWORD and ADMIN_PASSWORD_PUBLIC are set', () => {
    const meta = metaFor({ ADMIN_PASSWORD, ADMIN_PASSWORD_PUBLIC: 'true' });
    expect(meta.demoAccounts.at(-1)).toEqual({
      role: 'admin',
      email: 'admin@demo.local',
      password: ADMIN_PASSWORD,
    });
  });

  it('offers AI when an endpoint is configured or outside production', () => {
    expect(metaFor({ NODE_ENV: 'production' }).aiEnabled).toBe(false);
    expect(metaFor({ NODE_ENV: 'production', ...AI }).aiEnabled).toBe(true);
    expect(metaFor({ NODE_ENV: 'development' }).aiEnabled).toBe(true);
    expect(metaFor({ NODE_ENV: 'test' }).aiEnabled).toBe(true);
  });

  it('never exposes the AI endpoint or key', () => {
    const body = JSON.stringify(metaFor({ NODE_ENV: 'production', ...AI }));
    expect(body).not.toContain(AI.AI_API_KEY);
    expect(body).not.toContain('ai.example');
  });

  it('reports registration, poster mode, version and git SHA from the configuration', () => {
    expect(metaFor({})).toMatchObject({
      registrationEnabled: true,
      posters: 'remote',
      version: '0.0.0-dev',
      gitSha: 'unknown',
    });
    expect(
      metaFor({
        REGISTRATION_ENABLED: 'false',
        POSTERS: 'generated',
        APP_VERSION: '1.2.3',
        GIT_SHA: 'abc1234',
      }),
    ).toMatchObject({
      registrationEnabled: false,
      posters: 'generated',
      version: '1.2.3',
      gitSha: 'abc1234',
    });
  });
});
