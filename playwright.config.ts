import { defineConfig, devices } from '@playwright/test';
import {
  adminPassword,
  AI_STUB_PORT,
  aiStubKey,
  aiStubURL,
  APP_HOSTNAME,
  APP_PORT,
  apiBaseURL,
  baseURL,
  dataDir,
  isExternal,
  webDistCopy,
} from './e2e/support/env';

const isCI = Boolean(process.env.CI);

/**
 * End-to-end tests: the built app, started the way production runs it, driven by Chromium.
 * See e2e/README.md. With E2E_BASE_URL set, the suite targets that app and starts nothing.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  globalTeardown: './e2e/support/global-teardown.ts',
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // The machine is shared with other work: two workers locally, generous timeouts.
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : [['list']],

  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    launchOptions: isExternal
      ? {}
      : { args: [`--host-resolver-rules=MAP ${APP_HOSTNAME} 127.0.0.1`] },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    locale: 'en-GB',
    timezoneId: 'UTC',
    colorScheme: 'dark',
  },

  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts$/ },
    {
      name: 'chromium',
      testMatch: /\.spec\.ts$/,
      testIgnore: /reset-demo\.spec\.ts$/,
      dependencies: ['setup'],
    },
    {
      // Replaces the whole demo data set, so it runs alone, after everything else.
      name: 'reset-demo',
      testMatch: /reset-demo\.spec\.ts$/,
      dependencies: ['chromium'],
    },
  ],

  webServer: isExternal
    ? undefined
    : [
        {
          name: 'ai-stub',
          command: 'node e2e/support/ai-stub.mjs',
          url: `${aiStubURL}/__health`,
          env: { AI_STUB_PORT: String(AI_STUB_PORT), AI_STUB_KEY: aiStubKey },
          reuseExistingServer: false,
          timeout: 30_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
        {
          name: 'app',
          command: 'node apps/api/dist/main.js',
          url: `${apiBaseURL}/ready`,
          env: {
            NODE_ENV: 'production',
            HOST: '127.0.0.1',
            PORT: String(APP_PORT),
            DATA_DIR: dataDir,
            WEB_DIST: webDistCopy,
            ADMIN_PASSWORD: adminPassword ?? '',
            ADMIN_PASSWORD_PUBLIC: 'true',
            AI_API_URL: aiStubURL,
            AI_API_KEY: aiStubKey,
            // Every test registers its own throwaway users and signs in several times, far past
            // the per-IP limits (3 registrations an hour, 5 logins a minute) meant for people.
            // The API's integration tests cover the limiter itself.
            RATE_LIMIT_DISABLED: 'true',
            REGISTRATION_ENABLED: 'true',
            SEED_ON_START: 'true',
            POSTERS: 'remote',
            COOKIE_SECURE: 'false',
            // AI search also has per-address budgets (3 a minute) that RATE_LIMIT_DISABLED keeps,
            // so each AI test user sends its own X-Forwarded-For, as the API's tests do. Requests
            // without the header still count as 127.0.0.1.
            TRUST_PROXY: 'true',
            LOG_LEVEL: 'warn',
            APP_VERSION: '0.0.0-e2e',
            GIT_SHA: 'e2e0000000000000000000000000000000000000',
          },
          reuseExistingServer: false,
          // First start creates the database and seeds about 500 films.
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
      ],
});
