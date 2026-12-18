import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { THEME_STORAGE_KEY } from '@/lib/theme';
import { setMediaFeatures } from '@/test/mocks/match-media';
import { renderWithProviders } from '@/test/render';

const root = document.documentElement;

function toggle() {
  return screen.getByRole('button', { name: 'Dark theme' });
}

describe('ThemeToggle', () => {
  it('follows the system theme until the user chooses', () => {
    setMediaFeatures({ colorScheme: 'light' });
    renderWithProviders(<ThemeToggle />);

    expect(toggle()).toHaveAttribute('aria-pressed', 'false');

    act(() => setMediaFeatures({ colorScheme: 'dark' }));

    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(root).toHaveClass('dark');
    expect(root.style.colorScheme).toBe('dark');
  });

  it('switches theme on press and remembers the choice', async () => {
    setMediaFeatures({ colorScheme: 'dark' });
    const { userEvent } = renderWithProviders(<ThemeToggle />);

    await userEvent.click(toggle());

    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(root).not.toHaveClass('dark');
    expect(root.style.colorScheme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    await userEvent.click(toggle());
    expect(root).toHaveClass('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('keeps a saved choice when the system theme changes', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    setMediaFeatures({ colorScheme: 'dark' });
    renderWithProviders(<ThemeToggle />);

    act(() => setMediaFeatures({ colorScheme: 'light' }));
    act(() => setMediaFeatures({ colorScheme: 'dark' }));

    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(root).not.toHaveClass('dark');
  });

  it('picks up a choice made in another tab', () => {
    setMediaFeatures({ colorScheme: 'light' });
    renderWithProviders(<ThemeToggle />);

    act(() => {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY }));
    });

    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(root).toHaveClass('dark');
  });
});
