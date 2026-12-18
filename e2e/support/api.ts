import { randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { adminPassword } from './env';

/**
 * API helpers for setup steps and API-level journeys. A request context keeps the session cookie
 * (`sid`) it receives, like a browser; unsafe requests also need the CSRF header below.
 */

export type Role = 'member' | 'editor' | 'admin';

export interface User {
  id: number;
  email: string;
  displayName: string;
  role: Role;
  isDemo: boolean;
}

export interface Credentials {
  email: string;
  password: string;
}

export const API = '/api/v1';

/** The API's CSRF check: POST, PUT, PATCH and DELETE must carry it. */
export const CSRF_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

/** Short unique text for names and e-mail addresses, so re-runs and parallel tests never clash. */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;
}

type Body = Record<string, unknown> | unknown[];

/** Thin wrapper that adds the `/api/v1` prefix and the CSRF header. */
export class Api {
  constructor(readonly request: APIRequestContext) {}

  get(path: string, params?: Record<string, string | number | boolean | string[]>) {
    return this.request.get(`${API}${path}`, { params: toSearchParams(params) });
  }

  post(path: string, data?: Body) {
    return this.request.post(`${API}${path}`, { data, headers: CSRF_HEADERS });
  }

  put(path: string, data?: Body) {
    return this.request.put(`${API}${path}`, { data, headers: CSRF_HEADERS });
  }

  patch(path: string, data?: Body) {
    return this.request.patch(`${API}${path}`, { data, headers: CSRF_HEADERS });
  }

  delete(path: string) {
    return this.request.delete(`${API}${path}`, { headers: CSRF_HEADERS });
  }

  async login(credentials: Credentials): Promise<User> {
    const response = await this.post('/auth/login', { ...credentials });
    const body = await expectStatus<{ user: User }>(response, 200);
    return body.user;
  }

  async me(): Promise<User | null> {
    const body = await expectStatus<{ user: User | null }>(await this.get('/auth/me'), 200);
    return body.user;
  }
}

/** Repeated keys (`genre=a&genre=b`) for arrays, as the API expects. */
function toSearchParams(
  params?: Record<string, string | number | boolean | string[]>,
): URLSearchParams | undefined {
  if (!params) return undefined;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) search.append(key, String(item));
  }
  return search;
}

/** Asserts the status (showing the body when it differs) and returns the parsed JSON body. */
export async function expectStatus<T = unknown>(response: APIResponse, status: number): Promise<T> {
  const text = await response.text();
  expect(response.status(), `${response.url()} answered: ${text.slice(0, 500)}`).toBe(status);
  return (text ? JSON.parse(text) : undefined) as T;
}

interface DemoAccount extends Credentials {
  role: Role;
}

/**
 * Sign-in details of a demo account. Member and editor come from GET /meta (their passwords are
 * public on purpose). The admin also does when the app publishes it (ADMIN_PASSWORD_PUBLIC, as the
 * suite's own server does); otherwise E2E_ADMIN_PASSWORD must be set.
 */
export async function demoCredentials(
  request: APIRequestContext,
  role: Role,
): Promise<Credentials> {
  const response = await request.get(`${API}/meta`);
  const meta = await expectStatus<{ demoAccounts: DemoAccount[] }>(response, 200);
  const account = meta.demoAccounts.find((candidate) => candidate.role === role);
  if (account) return { email: account.email, password: account.password };
  if (role === 'admin' && adminPassword) {
    return { email: 'admin@demo.local', password: adminPassword };
  }
  throw new Error(
    `No ${role} credentials: GET /meta does not list them. Set E2E_ADMIN_PASSWORD for the admin.`,
  );
}

/** Signs `request` in as the demo account of `role`. */
export async function loginAs(request: APIRequestContext, role: Role): Promise<Api> {
  const api = new Api(request);
  await api.login(await demoCredentials(request, role));
  return api;
}

export interface RegisteredUser extends User {
  password: string;
}

/**
 * Registers a new member through the API; `request` is then signed in as that member.
 * Addresses use example.com: the API refuses the demo accounts' own domain.
 */
export async function registerUser(
  request: APIRequestContext,
  label = 'member',
): Promise<{ api: Api; user: RegisteredUser }> {
  const suffix = uniqueSuffix();
  const password = `e2e-${randomBytes(12).toString('base64url')}`;
  const api = new Api(request);
  const response = await api.post('/auth/register', {
    email: `e2e-${label}-${suffix}@example.com`,
    displayName: `E2E ${label} ${suffix}`,
    password,
  });
  const body = await expectStatus<{ user: User }>(response, 201);
  return { api, user: { ...body.user, password } };
}
