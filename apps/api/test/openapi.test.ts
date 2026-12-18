// Guards the generated API contract: the front end's types come from this document, so a route
// without a declared response type or access rule would silently become `unknown` there.
import type { OpenAPIObject } from '@nestjs/swagger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOpenApiDocument } from '../src/app.setup.js';
import { createTestApp, type TestApp } from './helpers/create-test-app.js';

const METHODS = ['get', 'put', 'post', 'delete', 'patch'] as const;
const ACCESS_LEVELS = ['public', 'member', 'editor', 'admin'];

interface Operation {
  key: string;
  operationId?: string;
  tags?: string[];
  access?: unknown;
  responses: Record<string, { content?: Record<string, { schema?: unknown }> }>;
}

function listOperations(document: OpenAPIObject): Operation[] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    METHODS.flatMap((method) => {
      const operation = item[method];
      if (!operation) {
        return [];
      }
      return [
        {
          key: `${method.toUpperCase()} ${path}`,
          operationId: operation.operationId,
          tags: operation.tags,
          access: (operation as unknown as Record<string, unknown>)['x-access'],
          responses: operation.responses as Operation['responses'],
        },
      ];
    }),
  );
}

describe('OpenAPI document', () => {
  let t: TestApp;
  let operations: Operation[];

  beforeAll(async () => {
    t = await createTestApp();
    operations = listOperations(createOpenApiDocument(t.app));
  });

  afterAll(async () => {
    await t.close();
  });

  it('declares every route of the v1 contract', () => {
    expect(operations.map((operation) => operation.key).sort()).toEqual(
      [
        'GET /health',
        'GET /ready',
        'GET /api/v1/meta',
        'POST /api/v1/auth/register',
        'POST /api/v1/auth/login',
        'POST /api/v1/auth/logout',
        'GET /api/v1/auth/me',
        'PATCH /api/v1/auth/password',
        'GET /api/v1/movies',
        'POST /api/v1/movies',
        'GET /api/v1/movies/{id}',
        'PATCH /api/v1/movies/{id}',
        'DELETE /api/v1/movies/{id}',
        'POST /api/v1/movies/{id}/restore',
        'GET /api/v1/catalog/facets',
        'GET /api/v1/genres',
        'GET /api/v1/people',
        'GET /api/v1/people/{id}',
        'GET /api/v1/me/watchlist',
        'PUT /api/v1/me/watchlist/{movieId}',
        'DELETE /api/v1/me/watchlist/{movieId}',
        'PUT /api/v1/movies/{id}/rating',
        'DELETE /api/v1/movies/{id}/rating',
        'GET /api/v1/movies/{id}/reviews',
        'POST /api/v1/movies/{id}/reviews',
        'PATCH /api/v1/reviews/{id}',
        'DELETE /api/v1/reviews/{id}',
        'PATCH /api/v1/reviews/{id}/moderation',
        'GET /api/v1/moderation/reviews',
        'POST /api/v1/search/interpret',
        'GET /api/v1/admin/users',
        'PATCH /api/v1/admin/users/{id}',
        'DELETE /api/v1/admin/users/{id}/sessions',
        'GET /api/v1/admin/audit-log',
        'GET /api/v1/admin/stats',
        'GET /api/v1/admin/runtime',
        'GET /api/v1/admin/export',
        'POST /api/v1/admin/reset-demo',
      ].sort(),
    );
  });

  it('gives every operation a success response with a schema (or an explicit 204)', () => {
    const missing = operations.filter((operation) => {
      const success = Object.entries(operation.responses).filter(([status]) =>
        /^2\d\d$/.test(status),
      );
      if (success.length === 0) {
        return true;
      }
      return success.some(
        ([status, response]) => status !== '204' && !response.content?.['application/json']?.schema,
      );
    });

    expect(missing.map((operation) => operation.key)).toEqual([]);
  });

  it('documents who may call every operation (x-access, from @Public or @Roles)', () => {
    const undocumented = operations.filter(
      (operation) => !ACCESS_LEVELS.includes(operation.access as string),
    );

    expect(undocumented.map((operation) => operation.key)).toEqual([]);
  });

  it('documents 401 and 403 on every operation that needs a session', () => {
    const missing = operations.filter(
      (operation) =>
        operation.access !== 'public' &&
        (!operation.responses['401'] || !operation.responses['403']),
    );

    expect(missing.map((operation) => operation.key)).toEqual([]);
  });

  it('uses unique operation ids and tags every operation', () => {
    const ids = operations.map((operation) => operation.operationId);

    expect(new Set(ids).size).toBe(ids.length);
    expect(operations.filter((operation) => !operation.tags?.length)).toEqual([]);
  });

  it('describes error responses as problem+json', () => {
    const errors = operations.flatMap((operation) =>
      Object.entries(operation.responses)
        .filter(([status]) => /^[45]\d\d$/.test(status))
        .map(([status, response]) => ({ key: `${operation.key} ${status}`, response })),
    );

    const wrong = errors.filter(({ response }) => !response.content?.['application/problem+json']);
    expect(wrong.map(({ key }) => key)).toEqual([]);
  });
});
