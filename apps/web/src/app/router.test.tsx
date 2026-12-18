import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeMovieDetail, makePage, testUsers } from '@/test/fixtures';
import { mockApi } from '@/test/msw';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

function heading() {
  return screen.findByRole('heading', { level: 1 });
}

describe('route guards', () => {
  it('sends anonymous visitors to sign in, remembering where they were going', async () => {
    const { router } = renderApp({ route: '/watchlist?sort=title' });

    expect(await heading()).toHaveTextContent('Sign in');
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe(
      `?next=${encodeURIComponent('/watchlist?sort=title')}`,
    );
  });

  it('shows the 403 page in place, naming the role needed, when the role is too low', async () => {
    const { router } = renderApp({ route: '/moderation', user: testUsers.member });

    expect(await heading()).toHaveTextContent('Staff only beyond this point');
    expect(screen.getByText('403 Forbidden')).toBeInTheDocument();
    expect(screen.getByText('editors and admins')).toBeInTheDocument();
    expect(
      screen.getByText(/signed in as Mina Member, who has the member role/),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/moderation');
  });

  it('lets an editor into editor pages but not admin ones', async () => {
    const { router } = renderApp({ route: '/moderation', user: testUsers.editor });
    expect(await heading()).toHaveTextContent('Review moderation');

    await router.navigate('/admin');
    expect(await screen.findByText('admins')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Staff only beyond this point',
    );
  });

  it('opens the admin area on its first section for admins', async () => {
    const { router } = renderApp({ route: '/admin', user: testUsers.admin });

    expect(await screen.findByRole('heading', { level: 2, name: 'Users' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/users');
  });

  it('lets members open their watchlist', async () => {
    renderApp({ route: '/watchlist', user: testUsers.member });
    expect(await heading()).toHaveTextContent('Your watchlist');
  });

  it('sends signed-in users away from sign-in to the page they wanted', async () => {
    const { router } = renderApp({ route: '/login?next=%2Fwatchlist', user: testUsers.member });

    expect(await heading()).toHaveTextContent('Your watchlist');
    expect(router.state.location.pathname).toBe('/watchlist');
  });

  it('ignores a next parameter that points to another site', async () => {
    const { router } = renderApp({
      route: `/register?next=${encodeURIComponent('//evil.example/phish')}`,
      user: testUsers.member,
    });

    expect(await heading()).toHaveTextContent('Browse the catalog');
    expect(router.state.location.pathname).toBe('/');
  });

  it('shows public pages to everyone', async () => {
    server.use(
      mockApi.get('/api/v1/movies/{id}', () => makeMovieDetail({ id: 42, title: 'Film 42' })),
      mockApi.get('/api/v1/movies/{id}/reviews', () => makePage([])),
    );
    renderApp({ route: '/movies/42' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Film 42' })).toBeInTheDocument();
  });

  it('shows the 404 page for unknown URLs', async () => {
    renderApp({ route: '/no/such/page' });
    expect(await heading()).toHaveTextContent('This reel is missing');
    expect(document.title).toBe('Page not found · Movie Library');
  });
});
