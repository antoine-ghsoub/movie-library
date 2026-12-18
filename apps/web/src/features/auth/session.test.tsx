import { act, render, screen, waitFor, within } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { api, unwrap } from '@/api/client';
import { queryKeys } from '@/api/queries';
import { AppProviders } from '@/app/providers';
import { RootLayout } from '@/app/RootLayout';
import { createRoutes } from '@/app/router';
import { PosterImage } from '@/components/media/PosterImage';
import { Toaster } from '@/components/ui/sonner';
import { makePage, testMeta, testUsers } from '@/test/fixtures';
import { mockApi, problem } from '@/test/msw';
import { createTestQueryClient, renderApp } from '@/test/render';
import { server } from '@/test/server';

describe('starting the app', () => {
  it('loads the session and the settings before the first page', async () => {
    let requests = 0;
    server.use(
      mockApi.get('/api/v1/auth/me', () => {
        requests += 1;
        return { user: testUsers.editor };
      }),
      mockApi.get('/api/v1/meta', () => {
        requests += 1;
        return { ...testMeta, version: '2.0.1' };
      }),
    );
    const queryClient = createTestQueryClient();
    const router = createMemoryRouter(createRoutes(queryClient), { initialEntries: ['/about'] });

    render(
      <AppProviders queryClient={queryClient} toaster={<Toaster />}>
        <RouterProvider router={router} flushSync={(update) => void flushSync(update)} />
      </AppProviders>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading Movie Library…');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'About Movie Library',
    );
    expect(screen.getByText('2.0.1')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Eddie Editor, account menu' }),
    ).toBeInTheDocument();
    expect(requests).toBe(2);
  });

  it('explains when the server cannot be reached', async () => {
    server.use(mockApi.get('/api/v1/meta', () => problem(503)));
    const queryClient = createTestQueryClient();
    const router = createMemoryRouter(createRoutes(queryClient));

    render(
      <AppProviders queryClient={queryClient} toaster={<Toaster />}>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'The server is not answering',
    );
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});

describe('signing out', () => {
  it('ends the session on the server, then leaves the protected page', async () => {
    let csrfHeader: string | null = null;
    server.use(
      mockApi.post('/api/v1/auth/logout', ({ request }) => {
        csrfHeader = request.headers.get('X-Requested-With');
      }),
    );
    const { userEvent, router, queryClient } = renderApp({
      route: '/moderation',
      user: testUsers.editor,
    });

    await userEvent.click(
      await screen.findByRole('button', { name: 'Eddie Editor, account menu' }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByText('You are signed out.')).toBeInTheDocument();
    expect(csrfHeader).toBe('XMLHttpRequest');
    expect(router.state.location.pathname).toBe('/');
    expect(queryClient.getQueryData(queryKeys.me)).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('keeps the user signed in when the server does not answer', async () => {
    server.use(mockApi.post('/api/v1/auth/logout', () => problem(503)));
    const { userEvent, router } = renderApp({ route: '/watchlist', user: testUsers.member });

    await userEvent.click(await screen.findByRole('button', { name: 'Mina Member, account menu' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByText('You are still signed in.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/watchlist');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your watchlist');
  });
});

describe('an expired session', () => {
  it('turns the app anonymous and asks for a sign-in on protected pages', async () => {
    // The page loads the watchlist itself; only the request below finds the session expired.
    server.use(mockApi.get('/api/v1/me/watchlist', () => makePage([])));
    const { router, queryClient } = renderApp({ route: '/watchlist', user: testUsers.member });
    await screen.findByRole('heading', { level: 2, name: 'Your watchlist is empty' });
    queryClient.setQueryData(['watchlist', 'probe'], 'private data');
    server.use(mockApi.get('/api/v1/me/watchlist', () => problem(401)));

    await act(async () => {
      await unwrap(api.GET('/api/v1/me/watchlist')).catch(() => undefined);
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?next=%2Fwatchlist');
    expect(screen.getByText('Your session has ended.')).toBeInTheDocument();
    expect(queryClient.getQueryData(['watchlist', 'probe'])).toBeUndefined();
  });

  it('changes nothing for a visitor who was not signed in', async () => {
    server.use(mockApi.get('/api/v1/me/watchlist', () => problem(401)));
    renderApp({ route: '/about' });
    await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });

    await act(async () => {
      await unwrap(api.GET('/api/v1/me/watchlist')).catch(() => undefined);
    });

    expect(screen.queryByText('Your session has ended.')).not.toBeInTheDocument();
  });
});

describe('app settings', () => {
  it('explains that sign-up is off instead of showing the form', async () => {
    renderApp({ route: '/register', meta: { registrationEnabled: false } });

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'New accounts are switched off',
    );
    expect(screen.getByRole('link', { name: 'Sign in instead' })).toHaveAttribute('href', '/login');
  });

  it('shows the sign-up page when it is on', async () => {
    renderApp({ route: '/register' });
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Create an account');
  });

  it('shows the running version and commit on the about page', async () => {
    renderApp({ route: '/about' });
    const version = await screen.findByRole('region', { name: 'Version' });

    expect(within(version).getByText('1.4.0')).toBeInTheDocument();
    expect(within(version).getByText('3f9c2ab')).toHaveAttribute('title', testMeta.gitSha);
  });

  it('says so when the build has no version', async () => {
    renderApp({ route: '/about', meta: { version: 'unknown', gitSha: 'unknown' } });
    const version = await screen.findByRole('region', { name: 'Version' });

    expect(within(version).getByText('Development build')).toBeInTheDocument();
    expect(within(version).getByText('Not recorded')).toBeInTheDocument();
  });

  it('draws every poster when the server runs without poster images', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.me, null);
    queryClient.setQueryData(queryKeys.meta, { ...testMeta, posters: 'generated' });
    const router = createMemoryRouter([
      {
        element: <RootLayout />,
        children: [
          {
            path: '*',
            element: <PosterImage title="Alien" src="https://upload.wikimedia.org/a.jpg" />,
          },
        ],
      },
    ]);

    render(
      <AppProviders queryClient={queryClient} toaster={<Toaster />}>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    await waitFor(() =>
      expect(screen.getByRole('img', { name: 'Poster for Alien' }).tagName).toBe('DIV'),
    );
    expect(document.querySelector('img')).toBeNull();
  });
});
