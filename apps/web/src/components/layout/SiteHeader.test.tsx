import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setMediaFeatures } from '@/test/mocks/match-media';
import { testUsers } from '@/test/fixtures';
import { renderApp } from '@/test/render';

async function mainNavLinks() {
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  return within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

describe('site header', () => {
  it('starts with a skip link to the main content', async () => {
    const { userEvent } = renderApp();
    await screen.findByRole('heading', { level: 1 });

    await userEvent.tab();

    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skipLink).toHaveFocus();
    expect(skipLink).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });

  it.each([
    ['an anonymous visitor', null, ['Browse']],
    ['a member', testUsers.member, ['Browse', 'Watchlist']],
    ['an editor', testUsers.editor, ['Browse', 'Watchlist', 'Add film', 'Moderation']],
    ['an admin', testUsers.admin, ['Browse', 'Watchlist', 'Add film', 'Moderation', 'Admin']],
  ])('shows %s the sections their role allows', async (_who, user, expected) => {
    renderApp({ user });
    expect(await mainNavLinks()).toEqual(expected);
  });

  it('offers anonymous visitors sign-in, coming back to the current page', async () => {
    renderApp({ route: '/movies/7' });
    await screen.findByRole('heading', { level: 1 });

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fmovies%2F7',
    );
    expect(screen.getByRole('link', { name: 'About & credits' })).toHaveAttribute('href', '/about');
  });

  it('shows the role in the account menu and signs out', async () => {
    const { userEvent, router } = renderApp({ route: '/watchlist', user: testUsers.editor });

    await userEvent.click(
      await screen.findByRole('button', { name: 'Eddie Editor, account menu' }),
    );
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Editor')).toBeInTheDocument();
    expect(within(menu).getByText('editor@demo.local')).toBeInTheDocument();
    expect(within(menu).getByText('Demo account')).toBeInTheDocument();

    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(await mainNavLinks()).toEqual(['Browse']);
  });

  it('moves the navigation into a menu sheet on small screens', async () => {
    setMediaFeatures({ width: 360 });
    const { userEvent, router } = renderApp({ user: testUsers.member });
    await screen.findByRole('heading', { level: 1 });

    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    const menuButton = await screen.findByRole('button', { name: 'Menu' });

    await userEvent.click(menuButton);
    const sheet = await screen.findByRole('dialog', { name: 'Menu' });
    const nav = within(sheet).getByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Browse', 'Watchlist', 'Account', 'About & credits']);
    expect(within(sheet).getByText('Member')).toBeInTheDocument();

    await userEvent.click(within(nav).getByRole('link', { name: 'Watchlist' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe('/watchlist');
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Your watchlist' })).toHaveFocus(),
    );
  });
});
