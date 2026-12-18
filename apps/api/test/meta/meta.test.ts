import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_EDITOR_PASSWORD, DEMO_MEMBER_PASSWORD } from '../../src/seed/demo-accounts.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

// Flag combinations are covered by src/modules/meta/meta.service.test.ts; this checks the route.
describe('GET /meta', () => {
  const adminPassword = 'admin-password-kept-private';
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ env: { ADMIN_PASSWORD: adminPassword, GIT_SHA: 'abc1234' } });
  });

  afterAll(async () => {
    await t.close();
  });

  it('answers anonymous callers with the public demo accounts and server flags', async () => {
    const response = await anonymous(t).get('/api/v1/meta').expect(200);

    expect(response.body).toEqual({
      demoAccounts: [
        { role: 'member', email: 'member@demo.local', password: DEMO_MEMBER_PASSWORD },
        { role: 'editor', email: 'editor@demo.local', password: DEMO_EDITOR_PASSWORD },
      ],
      aiEnabled: true,
      registrationEnabled: true,
      posters: 'remote',
      version: '0.0.0-dev',
      gitSha: 'abc1234',
    });
    expect(response.text).not.toContain(adminPassword);
  });

  it('gives a signed-in admin the same answer (the admin password stays private)', async () => {
    const response = await loginAs(t, 'admin').get('/api/v1/meta').expect(200);

    expect(response.body.demoAccounts).toHaveLength(2);
    expect(response.text).not.toContain(adminPassword);
  });
});

describe('GET /meta with a deliberately public admin password', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({
      env: { ADMIN_PASSWORD: 'local-compose-admin', ADMIN_PASSWORD_PUBLIC: 'true' },
    });
  });

  afterAll(async () => {
    await t.close();
  });

  it('lists the admin account too', async () => {
    const response = await anonymous(t).get('/api/v1/meta').expect(200);

    expect(response.body.demoAccounts).toContainEqual({
      role: 'admin',
      email: 'admin@demo.local',
      password: 'local-compose-admin',
    });
  });
});
