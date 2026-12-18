// A demo reset re-creates every person under a new id, so AI answers cached before it (24 hours)
// would point the `person` filter at rows that no longer exist. The reset clears that cache.
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { people, users, type UserRow } from '../../src/db/schema.js';
import { EMPTY_AI_OUTPUT } from '../../src/modules/search/interpret/prompt.js';
import { DEMO_ADMIN_EMAIL } from '../../src/seed/demo-accounts.js';
import { loginAs, type Agent } from '../helpers/agents.js';
import { createTestApp, type TestApp } from '../helpers/create-test-app.js';
import { startAiStub, structuredReply, type AiStub } from '../search/ai-stub.js';

describe('POST /admin/reset-demo and the AI search cache', () => {
  let stub: AiStub;
  let t: TestApp;
  let admin: Agent;

  /** Id of the person with exactly this name (ignoring case), as the search looks people up. */
  const personId = (name: string) =>
    t.db
      .select({ id: people.id })
      .from(people)
      .where(sql`${people.name} = ${name} collate nocase`)
      .get()?.id;

  const ask = (query: string) => admin.post('/api/v1/search/interpret').send({ query }).expect(200);

  beforeAll(async () => {
    stub = await startAiStub();
    t = await createTestApp({
      env: { SEED_ON_START: 'true', AI_API_URL: stub.url, AI_API_KEY: 'reset-cache-test-key' },
    });
    // The demo admin survives the reset, and with it this session.
    const demoAdmin = t.db.select().from(users).where(eq(users.email, DEMO_ADMIN_EMAIL)).get();
    admin = loginAs(t, demoAdmin as UserRow);
  });

  afterAll(async () => {
    await t.close();
    await stub.close();
  });

  it('answers again after a reset, with the new id of the person', async () => {
    // A seeded person whose name no one else has, so the search resolves it to one id.
    const { name } = t.db.get<{ name: string }>(
      sql`select name from people group by name collate nocase having count(*) = 1 limit 1`,
    );
    stub.reply(() =>
      structuredReply({ ...EMPTY_AI_OUTPUT, people: [name], explanation: `Films with ${name}.` }),
    );
    const before = personId(name)!;

    const first = await ask(`films with ${name}`);
    const cached = await ask(`Films with ${name}`);
    expect(first.body.filters).toEqual({ person: before });
    expect(cached.body).toEqual(first.body);
    expect(stub.requests).toHaveLength(1);

    await admin.post('/api/v1/admin/reset-demo').expect(204);
    const after = personId(name)!;
    expect(after).not.toBe(before);

    const recomputed = await ask(`films with ${name}`);

    expect(stub.requests).toHaveLength(2);
    expect(recomputed.body).toMatchObject({ source: 'ai', filters: { person: after } });
  });
});
