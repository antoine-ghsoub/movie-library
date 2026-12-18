import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';

describe('route changes', () => {
  it('does not announce or move focus on the first page load', async () => {
    renderApp({ route: '/about' });

    const heading = await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });
    expect(heading).not.toHaveFocus();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('moves focus to the new heading, updates the title and announces the page', async () => {
    const { userEvent } = renderApp({ route: '/' });
    await screen.findByRole('heading', { level: 1, name: 'Browse the catalog' });

    await userEvent.click(screen.getByRole('link', { name: 'About & credits' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'About Movie Library' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(document.title).toBe('About & credits · Movie Library');
    expect(screen.getByRole('status')).toHaveTextContent('About & credits');
  });

  it('leaves focus alone when only the query string changes', async () => {
    const { router, userEvent } = renderApp({ route: '/' });
    await screen.findByRole('heading', { level: 1, name: 'Browse the catalog' });
    const themeToggle = screen.getByRole('button', { name: 'Dark theme' });
    await userEvent.click(themeToggle);

    await router.navigate('/?genre=drama');

    expect(router.state.location.search).toBe('?genre=drama');
    expect(themeToggle).toHaveFocus();
    // The catalog has live regions of its own; the route announcer's is the one outside <main>.
    const main = screen.getByRole('main');
    const announcer = screen.getAllByRole('status').find((region) => !main.contains(region));
    expect(announcer).toBeEmptyDOMElement();
  });

  it('marks the current section in the navigation', async () => {
    renderApp({ route: '/' });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(nav.querySelector('[aria-current="page"]')).toHaveTextContent('Browse');
  });
});
