import { randomInt } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { Api, loginAs, registerUser, type RegisteredUser, type Role } from './api';
import { AiStub } from './ai-stub-client';
import { apiBaseURL, baseURL } from './env';

/**
 * The suite's `test`: Playwright's, plus
 * - `request` aimed at the app from Node (see env.ts for why it differs from the browser's URL);
 * - `api`, an anonymous Api, and `apiAs(role)` / `newMember()` for signed-in ones (each with its
 *   own cookie jar, disposed after the test);
 * - `pageIssues`, which records console errors, uncaught errors and failed requests of the app;
 * - `aiStub`, the AI stub's control endpoint;
 * - every request to another origin is blocked, so no test depends on the internet (posters then
 *   fall back to the generated ones, which is the designed behaviour).
 */

export interface PageIssues {
  /** Everything recorded so far, one line each. */
  list(): string[];
  /** Fails the test if anything was recorded. */
  expectNone(): void;
}

export interface NewMemberOptions {
  /**
   * Client address the server should see (it trusts X-Forwarded-For, see playwright.config.ts).
   * AI search is budgeted per address, so each AI test user gets its own.
   */
  forwardedFor?: string;
}

export interface SignedInMember {
  api: Api;
  user: RegisteredUser;
}

interface Fixtures {
  api: Api;
  apiAs: (role: Role) => Promise<Api>;
  newMember: (label?: string, options?: NewMemberOptions) => Promise<SignedInMember>;
  /**
   * Registers a fresh member and signs the test's browser context in as them (same session as
   * the returned `api`). For journeys that change data: the shared demo member stays untouched.
   */
  signInNewMember: (label?: string, options?: NewMemberOptions) => Promise<SignedInMember>;
  pageIssues: PageIssues;
  aiStub: AiStub;
}

const appOrigin = new URL(baseURL).origin;

function isAppUrl(url: string): boolean {
  return url.startsWith(`${appOrigin}/`) || url === appOrigin;
}

const ADDRESS_BLOCKS = ['192.0.2', '198.51.100', '203.0.113'];
// A random start per worker process, then sequential: unique within a worker, and a retry (a new
// worker) is unlikely to land on the addresses of the attempt it replaces.
let addressCounter = randomInt(ADDRESS_BLOCKS.length * 254);

/**
 * A client address for a test user, from the documentation ranges (RFC 5737), so per-address
 * budgets start empty.
 */
export function uniqueClientAddress(): string {
  addressCounter = (addressCounter + 1) % (ADDRESS_BLOCKS.length * 254);
  return `${ADDRESS_BLOCKS[Math.floor(addressCounter / 254)]}.${(addressCounter % 254) + 1}`;
}

function headersFor(options: NewMemberOptions = {}): Record<string, string> | undefined {
  return options.forwardedFor ? { 'X-Forwarded-For': options.forwardedFor } : undefined;
}

export const test = base.extend<Fixtures>({
  request: async ({ playwright }, use) => {
    const context = await playwright.request.newContext({ baseURL: apiBaseURL });
    await use(context);
    await context.dispose();
  },

  context: async ({ context }, use) => {
    await context.route(
      (url) => !isAppUrl(url.href),
      (route) => route.abort('blockedbyclient'),
    );
    await use(context);
  },

  api: async ({ request }, use) => {
    await use(new Api(request));
  },

  apiAs: async ({ playwright }, use) => {
    const contexts: APIRequestContext[] = [];
    await use(async (role) => {
      const context = await playwright.request.newContext({ baseURL: apiBaseURL });
      contexts.push(context);
      return loginAs(context, role);
    });
    await Promise.all(contexts.map((context) => context.dispose()));
  },

  newMember: async ({ playwright }, use) => {
    const contexts: APIRequestContext[] = [];
    await use(async (label, options) => {
      const context = await playwright.request.newContext({
        baseURL: apiBaseURL,
        extraHTTPHeaders: headersFor(options),
      });
      contexts.push(context);
      return registerUser(context, label);
    });
    await Promise.all(contexts.map((context) => context.dispose()));
  },

  signInNewMember: async ({ context, newMember }, use) => {
    await use(async (label, options) => {
      const member = await newMember(label, options);
      const { cookies } = await member.api.request.storageState();
      const session = cookies.find((cookie) => cookie.name === 'sid');
      if (!session) throw new Error('Registering did not set the session cookie.');
      // The API context talks to 127.0.0.1; the browser uses the app's host name.
      await context.addCookies([
        {
          name: session.name,
          value: session.value,
          domain: new URL(baseURL).hostname,
          path: '/',
          httpOnly: true,
          secure: session.secure,
          sameSite: session.sameSite,
        },
      ]);
      const headers = headersFor(options);
      if (headers) await context.setExtraHTTPHeaders(headers);
      return member;
    });
  },

  pageIssues: async ({ page }, use) => {
    const issues: string[] = [];
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      // The browser's own report of a blocked third-party request (see `context` above).
      const source = message.location().url;
      if (source && !isAppUrl(source)) return;
      if (/net::ERR_BLOCKED_BY_CLIENT/.test(message.text())) return;
      issues.push(`console error: ${message.text()}`);
    });
    page.on('pageerror', (error) => issues.push(`uncaught error: ${error.message}`));
    page.on('requestfailed', (request) => {
      if (!isAppUrl(request.url())) return;
      issues.push(
        `request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText}`,
      );
    });
    page.on('response', (response) => {
      if (response.status() >= 400 && isAppUrl(response.url())) {
        issues.push(`HTTP ${response.status()}: ${response.request().method()} ${response.url()}`);
      }
    });
    await use({
      list: () => [...issues],
      expectNone: () => expect(issues, 'console errors or failed requests').toEqual([]),
    });
  },

  aiStub: async ({ playwright }, use) => {
    const context = await playwright.request.newContext();
    await use(new AiStub(context));
    await context.dispose();
  },
});

export { expect };

/** Fails on serious or critical axe violations (WCAG 2.2 A and AA rules) on the current page. */
export async function expectNoSeriousA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.help} — ` +
        violation.nodes.map((node) => node.target.join(' ')).join(', '),
    );
  expect(serious, `axe violations on ${page.url()}`).toEqual([]);
}
