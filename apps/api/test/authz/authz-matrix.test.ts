// The authorisation matrix: every operation of the API, called by every kind of caller.
//
// The route table is read from the generated OpenAPI document at runtime, so no route can be left
// out: every operation carries an `x-access` extension (written by @Public() or @Roles()), and the
// guards must enforce exactly that level. Because the decorator writes both the extension and the
// guard metadata, the levels are also pinned in ACCESS_POLICY below: loosening a route (an admin
// route made public, say) fails here until the policy is changed on purpose.
//
// Requests use path ids that do not exist and send no body. An allowed caller may therefore get
// 200, 204, 400, 404 or 501 (a stub not built yet): any status except 401 and 403. The guards run
// before validation and before the handler, so a refused caller always gets 401 or 403.
import type { OpenAPIObject } from '@nestjs/swagger';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createOpenApiDocument } from '../../src/app.setup.js';
import { hasRole } from '../../src/common/auth/auth-user.js';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '../../src/common/auth/csrf.guard.js';
import { SessionCookie } from '../../src/common/auth/session-cookie.js';
import { SessionService } from '../../src/common/auth/session.service.js';
import { ROLES, type Role } from '../../src/common/domain.js';
import type { UserRow } from '../../src/db/schema.js';
import { anonymous, loginAs } from '../helpers/agents.js';
import { createTestApp } from '../helpers/create-test-app.js';
import { createUser } from '../helpers/factories.js';

const ACCESS_LEVELS = ['public', ...ROLES] as const;
type Access = (typeof ACCESS_LEVELS)[number];

type Actor = 'anonymous' | Role;
const ACTORS: readonly Actor[] = ['anonymous', ...ROLES];

const METHODS = ['get', 'put', 'post', 'patch', 'delete'] as const;
type Method = (typeof METHODS)[number];

/** Who may call what: the access model of the plan, written down independently of the code. */
const ACCESS_POLICY: Record<string, Access> = {
  'GET /health': 'public',
  'GET /ready': 'public',
  'GET /api/v1/meta': 'public',

  'POST /api/v1/auth/register': 'public',
  'POST /api/v1/auth/login': 'public',
  'POST /api/v1/auth/logout': 'public',
  'GET /api/v1/auth/me': 'public',
  'PATCH /api/v1/auth/password': 'member',

  'GET /api/v1/movies': 'public',
  'GET /api/v1/movies/{id}': 'public',
  'GET /api/v1/catalog/facets': 'public',
  'GET /api/v1/genres': 'public',
  'GET /api/v1/people': 'public',
  'GET /api/v1/people/{id}': 'public',
  'POST /api/v1/movies': 'editor',
  'PATCH /api/v1/movies/{id}': 'editor',
  'DELETE /api/v1/movies/{id}': 'editor',
  'POST /api/v1/movies/{id}/restore': 'admin',

  'GET /api/v1/me/watchlist': 'member',
  'PUT /api/v1/me/watchlist/{movieId}': 'member',
  'DELETE /api/v1/me/watchlist/{movieId}': 'member',
  'PUT /api/v1/movies/{id}/rating': 'member',
  'DELETE /api/v1/movies/{id}/rating': 'member',

  'GET /api/v1/movies/{id}/reviews': 'public',
  'POST /api/v1/movies/{id}/reviews': 'member',
  // Owner or editor: the handler checks ownership after the member check.
  'PATCH /api/v1/reviews/{id}': 'member',
  'DELETE /api/v1/reviews/{id}': 'member',
  'PATCH /api/v1/reviews/{id}/moderation': 'editor',
  'GET /api/v1/moderation/reviews': 'editor',

  'POST /api/v1/search/interpret': 'member',

  'GET /api/v1/admin/users': 'admin',
  'PATCH /api/v1/admin/users/{id}': 'admin',
  'DELETE /api/v1/admin/users/{id}/sessions': 'admin',
  'GET /api/v1/admin/audit-log': 'admin',
  'GET /api/v1/admin/stats': 'admin',
  'GET /api/v1/admin/runtime': 'admin',
  'GET /api/v1/admin/export': 'admin',
  'POST /api/v1/admin/reset-demo': 'admin',
};

/** Valid for every path parameter (they are all ids), and never an existing row. */
const MISSING_ID = '987654321';

/** Today's contract has 38 operations; far fewer means the document was not read correctly. */
const MIN_OPERATIONS = 30;

interface Operation {
  /** `GET /api/v1/movies/{id}`, as in the document. */
  key: string;
  method: Method;
  /** The path with every parameter replaced by MISSING_ID. */
  url: string;
  access: Access;
}

function listOperations(document: OpenAPIObject): Operation[] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    METHODS.flatMap((method) => {
      const operation = item[method] as Record<string, unknown> | undefined;
      if (!operation) {
        return [];
      }
      return [
        {
          key: `${method.toUpperCase()} ${path}`,
          method,
          url: path.replace(/\{[^}]+\}/g, MISSING_ID),
          access: operation['x-access'] as Access,
        },
      ];
    }),
  );
}

type Outcome = 401 | 403 | 'allowed';

/** What the guards must answer: the rule of the whole access model in five lines. */
function expectedOutcome(actor: Actor, access: Access): Outcome {
  if (access === 'public') {
    return 'allowed';
  }
  if (actor === 'anonymous') {
    return 401;
  }
  return hasRole(actor, access) ? 'allowed' : 403;
}

// The table has to exist when the tests are collected, so the app starts at module level.
const t = await createTestApp();
afterAll(async () => {
  await t.close();
});

const operations = listOperations(createOpenApiDocument(t.app));
const cases = operations.flatMap((operation) =>
  ACTORS.map((actor) => ({
    ...operation,
    actor,
    expected: expectedOutcome(actor, operation.access),
  })),
);

/** A cookie header for a new session of `user`, for requests that must not send the CSRF header. */
function sessionCookie(user: UserRow): string {
  const token = t.app.get(SessionService).create(user.id);
  return `${t.app.get(SessionCookie).name}=${token}`;
}

describe('authorisation matrix', () => {
  it('covers every operation of the OpenAPI document, each with a known access level', () => {
    expect(operations.length).toBeGreaterThanOrEqual(MIN_OPERATIONS);
    expect(operations.filter((operation) => !ACCESS_LEVELS.includes(operation.access))).toEqual([]);
    expect(new Set(operations.map((operation) => operation.access))).toEqual(
      new Set(ACCESS_LEVELS),
    );
    expect(cases).toHaveLength(operations.length * ACTORS.length);
  });

  it('declares, for every operation, the access level of the written policy', () => {
    const declared = Object.fromEntries(
      operations.map((operation) => [operation.key, operation.access]),
    );

    // A new route fails here until it is added to ACCESS_POLICY, with a deliberate level.
    expect(declared).toEqual(ACCESS_POLICY);
  });

  it.each(cases)(
    '$actor → $key ($access): $expected',
    async ({ actor, key, method, url, access, expected }) => {
      // A new user and session for every case, so that one case (signing out, a demo reset...)
      // can never change what another case sees.
      const agent = actor === 'anonymous' ? anonymous(t) : loginAs(t, actor);

      const response = await agent[method](url);

      if (expected === 'allowed') {
        expect([401, 403], `${actor} must reach ${key}`).not.toContain(response.status);
      } else if (expected === 401) {
        expect(response.status, `${actor} on ${key}`).toBe(401);
        expect(response.body.detail).toBe('Sign in to continue.');
      } else {
        expect(response.status, `${actor} on ${key}`).toBe(403);
        // The 403 comes from the role check, not from CSRF or a handler.
        expect(response.body.detail).toBe(`This action requires the ${access} role.`);
      }
    },
  );
});

describe('CSRF protection', () => {
  // An admin route that is safe to reach: the user does not exist, so it answers 404.
  const url = `/api/v1/admin/users/${MISSING_ID}`;

  it('rejects an unsafe request without X-Requested-With, even from an admin', async () => {
    const cookie = sessionCookie(createUser(t.db, { role: 'admin' }));

    const response = await request(t.http).patch(url).set('Cookie', cookie).send({}).expect(403);

    expect(response.body.detail).toBe('Missing X-Requested-With: XMLHttpRequest header.');
  });

  it('rejects an Origin that does not match the host, even from an admin', async () => {
    const cookie = sessionCookie(createUser(t.db, { role: 'admin' }));

    const response = await request(t.http)
      .patch(url)
      .set('Cookie', cookie)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Host', 'movies.test:4100')
      .set('Origin', 'http://evil.test')
      .send({})
      .expect(403);

    expect(response.body.detail).toBe('Cross-origin request rejected.');
  });

  it('lets the same admin request through with the header and a matching Origin', async () => {
    const cookie = sessionCookie(createUser(t.db, { role: 'admin' }));

    await request(t.http)
      .patch(url)
      .set('Cookie', cookie)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Host', 'movies.test:4100')
      .set('Origin', 'http://movies.test:4100')
      .send({})
      .expect(404);
  });
});

describe('role changes', () => {
  it('apply at once: a demoted editor’s existing session no longer reaches editor routes', async () => {
    const editorOperation = operations.find(
      (operation) => operation.access === 'editor' && operation.method === 'get',
    );
    if (!editorOperation) {
      throw new Error('The document has no GET operation for editors');
    }
    const editor = createUser(t.db, { role: 'editor' });
    const editorAgent = loginAs(t, editor);
    const before = await editorAgent.get(editorOperation.url);
    expect([401, 403]).not.toContain(before.status);

    await loginAs(t, 'admin')
      .patch(`/api/v1/admin/users/${editor.id}`)
      .send({ role: 'member' })
      .expect(200);

    // The old session was ended by the role change.
    await editorAgent.get(editorOperation.url).expect(401);
    // A new session carries the new role, read from the database on every request.
    await loginAs(t, editor).get(editorOperation.url).expect(403);
  });
});
