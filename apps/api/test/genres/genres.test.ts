import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GENRES } from '../../src/common/domain.js';
import { anonymous } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';

describe('GET /genres', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('lists the 18 genres by name, with their ids', async () => {
    const response = await anonymous(t).get('/api/v1/genres').expect(200);

    const expected = GENRES.map((genre, index) => ({ id: index + 1, ...genre })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    expect(response.body).toEqual({ items: expected });
  });
});
