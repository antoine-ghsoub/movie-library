import { expectStatus, uniqueSuffix } from './support/api';
import { isExternal } from './support/env';
import { expect, test } from './support/fixtures';

/**
 * POST /admin/reset-demo replaces the catalog and deletes every non-demo account and session, so
 * this spec runs in its own Playwright project, after all the others (see playwright.config.ts).
 * Against a shared server it would wipe what real visitors added: it only runs on the suite's own.
 */
test.describe.configure({ mode: 'serial' });

interface Page<T> {
  items: T[];
  total: number;
}

test('admin resets the demo data', async ({ apiAs, newMember, api: anonymous }) => {
  test.skip(
    isExternal && process.env.E2E_ALLOW_RESET !== 'true',
    'Resets all data; set E2E_ALLOW_RESET=true to run it against E2E_BASE_URL.',
  );
  const editor = await apiAs('editor');
  const admin = await apiAs('admin');
  const { api: member, user } = await newMember('reset');

  const catalog = await expectStatus<Page<{ id: number }>>(await anonymous.get('/movies'), 200);
  const film = await expectStatus<{ id: number }>(
    await editor.post('/movies', {
      title: `E2E Reset ${uniqueSuffix()}`,
      year: 1950,
      overview: 'Made only to be swept away by the reset.',
      genreSlugs: ['drama'],
      // The API requires at least one director.
      directors: [{ name: `E2E Director ${uniqueSuffix()}` }],
      cast: [],
    }),
    201,
  );

  expect((await member.post('/admin/reset-demo')).status()).toBe(403);
  expect((await admin.post('/admin/reset-demo')).status()).toBe(204);

  // The added film and the registered account are gone; the seed catalog is back.
  expect((await anonymous.get(`/movies/${film.id}`)).status()).toBe(404);
  const after = await expectStatus<Page<{ id: number }>>(await anonymous.get('/movies'), 200);
  expect(after.total).toBeLessThanOrEqual(catalog.total);
  expect(after.total).toBeGreaterThanOrEqual(200);
  expect(await member.me()).toBeNull();
  const users = await expectStatus<Page<{ id: number }>>(
    await admin.get('/admin/users', { q: user.email }),
    200,
  );
  expect(users.total).toBe(0);

  // The caller stays signed in; other sessions (the editor's) were ended.
  expect(await admin.me()).toMatchObject({ role: 'admin' });
  expect(await editor.me()).toBeNull();

  const log = await expectStatus<Page<{ action: string }>>(
    await admin.get('/admin/audit-log', { action: 'demo.reset' }),
    200,
  );
  expect(log.total).toBeGreaterThanOrEqual(1);
});
