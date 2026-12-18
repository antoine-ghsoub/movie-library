import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { ProbeModule } from './probe.module.js';

const PROBE = '/api/v1/probe';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('errors and request IDs', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ imports: [ProbeModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  describe('X-Request-Id', () => {
    it('is generated when the client sends none', async () => {
      const response = await request(t.http).get('/health').expect(200);

      expect(response.headers['x-request-id']).toMatch(UUID);
    });

    it('honours a well-formed incoming ID', async () => {
      const response = await request(t.http)
        .get('/health')
        .set('X-Request-Id', 'proxy-1234.abc')
        .expect(200);

      expect(response.headers['x-request-id']).toBe('proxy-1234.abc');
    });

    it('replaces a malformed incoming ID', async () => {
      const response = await request(t.http)
        .get('/health')
        .set('X-Request-Id', 'has spaces and <script>')
        .expect(200);

      expect(response.headers['x-request-id']).toMatch(UUID);
    });
  });

  it('answers unknown routes with a 404 problem carrying the request ID', async () => {
    const response = await request(t.http).get('/api/v1/nope?secret=1').expect(404);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'Cannot GET /api/v1/nope?secret=1',
      instance: '/api/v1/nope',
      requestId: response.headers['x-request-id'],
    });
  });

  it('maps validation failures to errors[] with dotted paths', async () => {
    const response = await anonymous(t)
      .post(`${PROBE}/validate`)
      .send({ title: '', unexpected: true, items: [{ name: 'ok' }, { name: 5 }] })
      .expect(400);

    expect(response.body).toMatchObject({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'The request is invalid.',
    });
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        { path: 'title', message: 'title must be longer than or equal to 1 characters' },
        { path: 'unexpected', message: 'property unexpected should not exist' },
        { path: 'items.1.name', message: 'name must be a string' },
      ]),
    );
  });

  it('answers a malformed JSON body with a 400 problem', async () => {
    const response = await anonymous(t)
      .post(`${PROBE}/validate`)
      .set('Content-Type', 'application/json')
      .send('{"title": ')
      .expect(400);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({ status: 400 });
  });

  it('maps a UNIQUE violation to 409 without SQL details', async () => {
    const response = await anonymous(t).post(`${PROBE}/duplicate`).expect(409);

    expect(response.body).toMatchObject({ status: 409, title: 'Conflict' });
    expect(JSON.stringify(response.body)).not.toMatch(/UNIQUE|users|email|insert/i);
  });

  it('turns unexpected errors into an opaque 500', async () => {
    const response = await request(t.http).get(`${PROBE}/crash`).expect(500);

    expect(response.body).toMatchObject({ status: 500, title: 'Internal Server Error' });
    expect(JSON.stringify(response.body)).not.toMatch(/secret|app\.db|at /);
  });

  describe('contract stubs', () => {
    it('answer 501 until a feature module implements them', async () => {
      const response = await request(t.http).get('/api/v1/movies').expect(501);

      expect(response.body).toMatchObject({ status: 501, title: 'Not Implemented' });
    });

    it('validate their query before the handler runs', async () => {
      await request(t.http).get('/api/v1/movies?genre=drama&yearFrom=1990&limit=60').expect(501);

      const response = await request(t.http)
        .get('/api/v1/movies?genre=nope&limit=0&sort=random&extra=1')
        .expect(400);
      expect(response.body.errors.map((error: { path: string }) => error.path).sort()).toEqual([
        'extra',
        'genre',
        'limit',
        'sort',
      ]);
    });

    it('reject a non-numeric id with a 400 on the parameter', async () => {
      const response = await request(t.http).get('/api/v1/movies/12abc').expect(400);

      expect(response.body.errors).toEqual([
        { path: 'id', message: 'id must be a positive integer' },
      ]);
    });
  });
});
