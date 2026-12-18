import { screen, waitFor, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminRuntime } from '@/api';
import { RUNTIME_REFRESH_MS, runtimeQueryOptions } from '@/features/admin/queries';
import { makeRuntime, makeStats } from '@/features/admin/test-fixtures';
import { expectNoAxeViolations } from '@/test/axe';
import { testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

// The first render waits for these lazy routes. Load them up front, so a cold start on a busy
// machine (every test file transforming modules at once) does not eat the first test's time.
// recharts is large, and transforming it on a chart's first render would slow the next test.
beforeAll(
  () =>
    Promise.all([
      import('@/features/admin/pages/AdminLayout'),
      import('@/features/admin/pages/AdminStatsPage'),
      import('@/features/admin/components/CountBarChart'),
    ]),
  60_000,
);

interface Calls {
  stats: number;
  runtime: number;
}

function serveDashboard(runtime: AdminRuntime = makeRuntime()): Calls {
  const calls: Calls = { stats: 0, runtime: 0 };
  server.use(
    mockApi.get('/api/v1/admin/stats', () => {
      calls.stats += 1;
      return makeStats();
    }),
    mockApi.get('/api/v1/admin/runtime', () => {
      calls.runtime += 1;
      return runtime;
    }),
  );
  return calls;
}

async function openStats() {
  const view = renderApp({ route: '/admin/stats', user: testUsers.admin });
  await screen.findByRole('heading', { level: 2, name: 'Stats & maintenance' });
  return view;
}

function group(name: string) {
  return screen.getByRole('heading', { level: 4, name }).closest('section') as HTMLElement;
}

/** The value next to a term in a description list. */
function valueOf(container: HTMLElement, term: string) {
  return within(container).getByText(term).nextElementSibling;
}

// Each test drives the whole app; give it room when the machine is busy.
const PAGE_TEST_TIMEOUT = 15_000;

describe('AdminStatsPage: stats', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('shows the totals as labelled figures', async () => {
    serveDashboard();
    await openStats();

    const films = await screen.findByText('Films', { selector: 'dt' });
    expect(films.nextElementSibling).toHaveTextContent('500');
    expect(screen.getByText('People', { selector: 'dt' }).nextElementSibling).toHaveTextContent(
      '3,200',
    );
    expect(
      screen.getByText('Watchlist entries', { selector: 'dt' }).nextElementSibling,
    ).toHaveTextContent('230');
  });

  it('gives every chart a caption with its reading and a data table', async () => {
    serveDashboard();
    const { userEvent } = await openStats();

    const decades = await screen.findByRole('figure', { name: 'Films by decade' });
    expect(decades).toHaveTextContent('Highest: 2000s, 84 films.');
    // The drawing is hidden from assistive technology; the table carries the numbers.
    expect(decades.querySelector('[aria-hidden="true"]')).not.toBeNull();

    await userEvent.click(within(decades).getByText('Show the numbers'));
    const table = within(decades).getByRole('table', { name: 'Films by decade' });
    expect(
      within(table)
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual(['DecadeFilms', '1980s64', '1990s0', '2000s84']);
    expect(within(table).getByRole('rowheader', { name: '1990s' })).toBeInTheDocument();

    for (const [name, reading] of [
      ['Ratings by score', 'Highest: 8, 310 ratings.'],
      ['Films by genre', 'Highest: Drama, 210 films.'],
      ['Users by role', 'Highest: Member, 44 users.'],
    ] as const) {
      const figure = screen.getByRole('figure', { name });
      expect(figure).toHaveTextContent(reading);
      expect(within(figure).getByRole('table', { name, hidden: true })).toBeInTheDocument();
    }
  });

  it('lists the top rated and most watchlisted films with links', async () => {
    serveDashboard();
    await openStats();

    const topRated = await waitFor(() => group('Top rated'));
    expect(within(topRated).getByRole('link', { name: 'Blade Runner' })).toHaveAttribute(
      'href',
      '/movies/42',
    );
    expect(topRated).toHaveTextContent('(1982) · 8.7 from 21 ratings');
    expect(group('Most watchlisted')).toHaveTextContent('Alien (1979) · on 9 watchlists');
  });

  it('offers a retry when the stats fail', async () => {
    serveDashboard();
    server.use(mockApi.get('/api/v1/admin/stats', () => problem(500)));
    await openStats();
    expect(await screen.findByText('Could not load the stats')).toBeInTheDocument();
  });
});

describe('AdminStatsPage: server', { timeout: PAGE_TEST_TIMEOUT }, () => {
  it('shows build, memory, database, event loop and AI figures', async () => {
    serveDashboard();
    await openStats();

    const build = await waitFor(() => group('Build'));
    expect(valueOf(build, 'Version')).toHaveTextContent('1.4.0');
    expect(valueOf(build, 'Commit')).toHaveTextContent('3f9c2ab');
    expect(
      within(build).getByTitle('3f9c2ab71e04d5c6b8a9f0e1d2c3b4a5f6e7d8c9'),
    ).toBeInTheDocument();
    expect(valueOf(build, 'Uptime')).toHaveTextContent('2 h 13 min');

    const memory = group('Memory');
    expect(valueOf(memory, 'Container, in use')).toHaveTextContent('150 MiB');
    expect(valueOf(memory, 'Container, peak')).toHaveTextContent('210 MiB');
    expect(valueOf(memory, 'Container, limit')).toHaveTextContent('512 MiB');

    const database = group('Database and event loop');
    expect(valueOf(database, 'Database file')).toHaveTextContent('4.0 MiB');
    expect(valueOf(database, 'Write-ahead log')).toHaveTextContent('117 KiB');
    expect(valueOf(database, 'Event loop delay, median')).toHaveTextContent('10.2 ms');
    expect(valueOf(database, 'Event loop delay, 99th percentile')).toHaveTextContent('14.8 ms');

    const ai = group('AI search');
    expect(valueOf(ai, 'Mode')).toHaveTextContent('Live AI endpoint');
    expect(valueOf(ai, 'Failed calls')).toHaveTextContent('1');
    expect(screen.getByText(/^Updated at .+\. Refreshes every 15 seconds\.$/)).toBeInTheDocument();
  });

  it('says "Not available" when the server runs outside a container', async () => {
    serveDashboard(
      makeRuntime({
        cgroup: { currentBytes: null, peakBytes: null, limitBytes: null },
        gitSha: 'unknown',
        ai: {
          mode: 'fake',
          calls: 0,
          failures: 0,
          cacheHits: 0,
          queued: 0,
          fallbacks: 0,
          lastCallAt: null,
          lastDurationMs: null,
        },
      }),
    );
    await openStats();

    const memory = await waitFor(() => group('Memory'));
    for (const term of ['Container, in use', 'Container, peak', 'Container, limit']) {
      expect(valueOf(memory, term)).toHaveTextContent('Not available');
    }
    expect(valueOf(group('Build'), 'Commit')).toHaveTextContent('Not recorded');
    expect(valueOf(group('AI search'), 'Mode')).toHaveTextContent('Local stand-in');
  });

  it('says "No limit" for a container without a memory limit', async () => {
    serveDashboard(
      makeRuntime({ cgroup: { currentBytes: 1024, peakBytes: null, limitBytes: null } }),
    );
    await openStats();

    const memory = await waitFor(() => group('Memory'));
    expect(valueOf(memory, 'Container, in use')).toHaveTextContent('1.0 KiB');
    expect(valueOf(memory, 'Container, peak')).toHaveTextContent('Not available');
    expect(valueOf(memory, 'Container, limit')).toHaveTextContent('No limit');
  });

  it('refreshes every 15 seconds, and not while the tab is hidden', () => {
    expect(RUNTIME_REFRESH_MS).toBe(15_000);
    expect(runtimeQueryOptions.refetchInterval).toBe(15_000);
    // React Query's default; the page relies on it to stop polling in background tabs.
    expect(runtimeQueryOptions.refetchIntervalInBackground).not.toBe(true);
  });
});

describe('AdminStatsPage: maintenance', { timeout: PAGE_TEST_TIMEOUT }, () => {
  const createObjectURL = vi.fn(() => 'blob:export');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
  });

  it('downloads the export under the server’s file name', async () => {
    serveDashboard();
    server.use(
      mockApi.get(
        '/api/v1/admin/export',
        () =>
          new HttpResponse(JSON.stringify({ movies: [] }), {
            headers: {
              'Content-Type': 'application/json',
              'Content-Disposition': 'attachment; filename="movielib-export-2026-12-18.json"',
            },
          }),
      ),
    );
    const clicked: { href: string; download: string; attached: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download, attached: this.isConnected });
    });
    const { userEvent } = await openStats();

    await userEvent.click(screen.getByRole('button', { name: 'Download export' }));

    expect(await screen.findByText('Export ready')).toBeInTheDocument();
    expect(screen.getByText('Saved as movielib-export-2026-12-18.json.')).toBeInTheDocument();
    expect(clicked).toEqual([
      { href: 'blob:export', download: 'movielib-export-2026-12-18.json', attached: true },
    ]);
    // The response body as it came, not re-encoded. (Blob comes from another realm here, so
    // no instanceof check.)
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(await blob.text()).toBe('{"movies":[]}');
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('says so when the export fails', async () => {
    serveDashboard();
    server.use(mockApi.get('/api/v1/admin/export', () => problem(500)));
    const { userEvent } = await openStats();

    await userEvent.click(screen.getByRole('button', { name: 'Download export' }));
    expect(await screen.findByText('The export did not download')).toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('resets only once RESET is typed, then shows a summary and fresh stats', async () => {
    const calls = serveDashboard();
    let resets = 0;
    server.use(
      mockApi.post('/api/v1/admin/reset-demo', () => {
        resets += 1;
      }),
    );
    const { userEvent } = await openStats();
    await screen.findByRole('figure', { name: 'Films by decade' });
    const statsBefore = calls.stats;

    await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reset the demo data?' });
    expect(dialog).toHaveTextContent('This cannot be undone.');
    expect(within(dialog).getByText('Deleted')).toBeInTheDocument();
    expect(within(dialog).getByText('Kept').nextElementSibling).toHaveTextContent(
      'Admin accounts, the demo accounts and their passwords, and the audit log.',
    );
    const input = within(dialog).getByRole('textbox', { name: 'Type RESET to confirm' });
    const confirm = within(dialog).getByRole('button', { name: 'Reset demo data' });

    await userEvent.click(confirm);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(/Type RESET exactly to reset the demo data\./);
    expect(input).toHaveFocus();

    await userEvent.type(input, 'reset');
    await userEvent.click(confirm);
    expect(resets).toBe(0);

    await userEvent.clear(input);
    await userEvent.type(input, 'RESET{Enter}');

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(resets).toBe(1);
    const summary = await screen.findByText(/^Demo data reset at /);
    expect(summary.closest('[role="status"]')).toHaveTextContent('Restored from the seed data');
    expect(
      await screen.findByText('The catalog and demo activity are back to their starting point.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(calls.stats).toBeGreaterThan(statsBefore));
  });

  it('keeps the dialog open with the reason when the reset fails', async () => {
    serveDashboard();
    server.use(
      mockApi.post('/api/v1/admin/reset-demo', () =>
        problem(403, { detail: 'You do not have permission to do that.' }),
      ),
    );
    const { userEvent } = await openStats();

    await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'RESET');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset demo data' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The demo data was not resetYou do not have permission to do that.',
    );
    expect(screen.queryByText(/^Demo data reset at /)).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Reset demo data' })).toHaveFocus();
  });

  // axe over the whole dashboard (charts included) takes a few seconds in jsdom.
  const AXE_TIMEOUT = 20_000;

  it(
    'has no axe violations',
    async () => {
      serveDashboard();
      await openStats();
      await screen.findByRole('figure', { name: 'Films by decade' });
      await waitFor(() => group('Build'));
      await expectNoAxeViolations(document.body, { checkLandmarks: true });
    },
    AXE_TIMEOUT,
  );

  it(
    'has no axe violations with the reset dialog open',
    async () => {
      serveDashboard();
      const { userEvent } = await openStats();
      await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));
      const dialog = await screen.findByRole('alertdialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Reset demo data' }));
      await expectNoAxeViolations(dialog);
    },
    AXE_TIMEOUT,
  );
});
