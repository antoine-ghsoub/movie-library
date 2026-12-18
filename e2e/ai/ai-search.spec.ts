import { expectStatus, uniqueSuffix } from '../support/api';
import { isExternal, NEEDS_AI_STUB } from '../support/env';
import { expect, test, uniqueClientAddress } from '../support/fixtures';

/**
 * AI search through the real HTTP client and the local AI stub. Every test that steers the stub
 * lives in this file and runs in order, because the stub's "next answer" is shared.
 *
 * The server allows 6 AI calls a minute in total; each test first waits for room
 * (aiStub.waitForRoom), and the rate-limited case runs last because it makes the server pause.
 */

interface Interpretation {
  filters: Record<string, unknown>;
  explanation: string;
  source: 'ai' | 'fallback';
  notice: string | null;
}

test('anonymous visitors cannot ask the AI', async ({ api }) => {
  const response = await api.post('/search/interpret', { query: 'westerns from the 60s' });
  expect(response.status()).toBe(401);
  expect(response.headers()['content-type']).toMatch(/^application\/problem\+json/);
});

test.describe('AI search through the stub', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(isExternal, NEEDS_AI_STUB);

  test('happy path: the answer becomes validated filters', async ({ newMember, aiStub, api }) => {
    const { api: member } = await newMember('ai', { forwardedFor: uniqueClientAddress() });
    await aiStub.waitForRoom(1);
    await aiStub.nextAnswer({
      mode: 'normal',
      structured: {
        keywords: '',
        genres: ['science-fiction'],
        yearFrom: 1990,
        yearTo: 1999,
        runtimeMax: 120,
        explanation: 'Science fiction from 1990 to 1999, at most 120 minutes.',
      },
    });
    const query = `90s sci-fi under two hours ${uniqueSuffix()}`;
    const callsBefore = (await aiStub.state()).calls;

    const result = await expectStatus<Interpretation>(
      await member.post('/search/interpret', { query }),
      200,
    );
    expect(result).toMatchObject({
      source: 'ai',
      notice: null,
      explanation: 'Science fiction from 1990 to 1999, at most 120 minutes.',
      filters: { genre: ['science-fiction'], yearFrom: 1990, yearTo: 1999, runtimeMax: 120 },
    });

    // What the API sent: the right key, model and schema; the stub keeps no prompt or key.
    const state = await aiStub.state();
    expect(state.calls).toBe(callsBefore + 1);
    expect(state.last).toMatchObject({ authorized: true, status: 200, model: 'haiku' });
    expect(state.last?.hasSystem).toBe(true);
    expect(state.last?.schemaProperties).toEqual(
      expect.arrayContaining(['keywords', 'genres', 'yearFrom', 'sort', 'explanation']),
    );

    // The filters are a normal catalog query.
    const movies = await api.get('/movies', {
      genre: ['science-fiction'],
      yearFrom: 1990,
      yearTo: 1999,
      runtimeMax: 120,
    });
    expect(movies.status()).toBe(200);

    // Asking the same question again is answered from the cache, without a call.
    const again = await expectStatus<Interpretation>(
      await member.post('/search/interpret', { query }),
      200,
    );
    expect(again).toEqual(result);
    expect((await aiStub.state()).calls).toBe(callsBefore + 1);
  });

  test('AI endpoint failure (502): plain-search fallback with `ai_unavailable`', async ({
    newMember,
    aiStub,
  }) => {
    const { api: member } = await newMember('ai-502', { forwardedFor: uniqueClientAddress() });
    await aiStub.waitForRoom(1);
    await aiStub.nextAnswer({ mode: 'unavailable' });

    const response = await member.post('/search/interpret', {
      query: `space opera ${uniqueSuffix()}`,
    });
    const result = await expectStatus<Interpretation>(response, 200);
    expect(result.source).toBe('fallback');
    expect(result.notice).toBe('ai_unavailable');
    expect(result.explanation).not.toBe('');
    expect((await aiStub.state()).last?.status).toBe(502);
  });

  test('a user over their own limit gets 429 with Retry-After', async ({ newMember, aiStub }) => {
    const { api: member } = await newMember('ai-limit', { forwardedFor: uniqueClientAddress() });
    // The limit is 3 AI answers a minute per user.
    await aiStub.waitForRoom(3);
    for (let index = 1; index <= 3; index++) {
      const result = await expectStatus<Interpretation>(
        await member.post('/search/interpret', {
          query: `thrillers part ${index} ${uniqueSuffix()}`,
        }),
        200,
      );
      expect(result.source).toBe('ai');
    }
    const callsBefore = (await aiStub.state()).calls;

    const limited = await member.post('/search/interpret', {
      query: `thrillers part 4 ${uniqueSuffix()}`,
    });
    expect(limited.status()).toBe(429);
    expect(limited.headers()['content-type']).toMatch(/^application\/problem\+json/);
    expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
    // Refused before any call to the AI.
    expect((await aiStub.state()).calls).toBe(callsBefore);
  });

  // The Ask AI panel in the catalog, for a fresh member with its own address.
  test.describe('Ask AI in the catalog', () => {
    test('happy path: the answer becomes chips in the URL', async ({
      page,
      aiStub,
      signInNewMember,
    }) => {
      await signInNewMember('ai-ui', { forwardedFor: uniqueClientAddress() });
      await aiStub.waitForRoom(1);
      await aiStub.nextAnswer({
        mode: 'normal',
        structured: {
          keywords: '',
          genres: ['science-fiction'],
          yearFrom: 1990,
          yearTo: 1999,
          explanation: 'Science fiction from the 1990s.',
        },
      });

      // 1. Switch the search mode to Ask AI and ask a sentence.
      await page.goto('/');
      await page
        .getByRole('tablist', { name: 'Search mode' })
        .getByRole('tab', { name: 'Ask AI' })
        .click();
      const panel = page.getByRole('search', { name: 'Ask AI' });
      await panel
        .getByRole('textbox', { name: 'Describe the film you are in the mood for' })
        .fill(`90s sci-fi ${uniqueSuffix()}`);
      await panel.getByRole('button', { name: 'Ask AI' }).click();

      // 2. The filters land in the URL as removable chips, with the AI's explanation.
      await expect(page).toHaveURL(/genre=science-fiction&yearFrom=1990&yearTo=1999/);
      const chips = page.getByRole('list', { name: 'Active filters' });
      await expect(
        chips.getByRole('button', { name: 'Remove filter: Science Fiction' }),
      ).toBeVisible();
      await expect(chips.getByRole('button', { name: 'Remove filter: 1990–1999' })).toBeVisible();
      await expect(
        page.getByText('Ask AI understood: Science fiction from the 1990s.'),
      ).toBeVisible();

      // 3. Reloading the shared URL keeps the chips and does not ask the AI again.
      const calls = (await aiStub.state()).calls;
      await page.reload();
      await expect(
        chips.getByRole('button', { name: 'Remove filter: Science Fiction' }),
      ).toBeVisible();
      expect((await aiStub.state()).calls).toBe(calls);
    });

    test('fallback notice when the AI fails', async ({ page, aiStub, signInNewMember }) => {
      await signInNewMember('ai-ui-502', { forwardedFor: uniqueClientAddress() });
      await aiStub.waitForRoom(1);
      await aiStub.nextAnswer({ mode: 'unavailable' });

      await page.goto('/');
      await page.getByRole('tab', { name: 'Ask AI' }).click();
      const panel = page.getByRole('search', { name: 'Ask AI' });
      // A word no title contains, so the plain search behind the notice finds nothing.
      const query = `zqx${uniqueSuffix()}`;
      await panel
        .getByRole('textbox', { name: 'Describe the film you are in the mood for' })
        .fill(query);
      await panel.getByRole('button', { name: 'Ask AI' }).click();

      // A specific message, and a plain text search for the sentence instead.
      await expect(page.getByText('Ask AI could not help.')).toBeVisible();
      await expect(
        page.getByText(
          `The AI helper could not be reached. Showing plain search results for “${query}” instead.`,
        ),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`[?&]q=${query}`));
      await expect(page.getByRole('heading', { level: 3, name: 'No films match' })).toBeVisible();
      expect((await aiStub.state()).last?.status).toBe(502);
    });
  });

  // Last: the server then stops calling the AI for the Retry-After period.
  test('AI endpoint rate limit (429): fallback with `ai_busy` and the pause is respected', async ({
    newMember,
    aiStub,
  }) => {
    const { api: member } = await newMember('ai-429', { forwardedFor: uniqueClientAddress() });
    await aiStub.waitForRoom(1);
    await aiStub.nextAnswer({ mode: 'rate_limited', retryAfter: 2 });

    const response = await member.post('/search/interpret', {
      query: `heist films ${uniqueSuffix()}`,
    });
    const result = await expectStatus<Interpretation>(response, 200);
    expect(result).toMatchObject({ source: 'fallback', notice: 'ai_busy' });
    expect(response.headers()['retry-after']).toBe('2');

    // During the pause the server answers at once, without calling the AI.
    const callsBefore = (await aiStub.state()).calls;
    const during = await expectStatus<Interpretation>(
      await member.post('/search/interpret', { query: `noir ${uniqueSuffix()}` }),
      200,
    );
    expect(during.notice).toBe('ai_busy');
    expect((await aiStub.state()).calls).toBe(callsBefore);
  });
});
