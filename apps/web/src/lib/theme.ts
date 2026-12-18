import { useSyncExternalStore } from 'react';

/**
 * Light and dark themes. The app follows the operating system until the user picks a theme,
 * which is then saved in localStorage. public/theme-init.js applies the same rule before the
 * first paint; this module keeps <html> in sync afterwards.
 */
export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

/** Shared with public/theme-init.js. */
export const THEME_STORAGE_KEY = 'movielib-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function readThemePreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

function systemPrefersDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference !== 'system') return preference;
  return systemPrefersDark() ? 'dark' : 'light';
}

function applyTheme(theme: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
}

const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage is unavailable: the choice still applies until the page reloads.
  }
  applyTheme(resolveTheme(preference));
  notify();
}

/**
 * Subscribes to everything that can change the theme: a choice made in this tab, a choice made
 * in another tab (storage event) and a system change while the preference is "system".
 */
function subscribe(listener: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  const onExternalChange = () => {
    applyTheme(resolveTheme(readThemePreference()));
    listener();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) onExternalChange();
  };

  listeners.add(listener);
  media.addEventListener('change', onExternalChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    media.removeEventListener('change', onExternalChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useTheme() {
  const preference = useSyncExternalStore(subscribe, readThemePreference);
  const systemDark = useSyncExternalStore(subscribe, systemPrefersDark);
  const resolvedTheme: ResolvedTheme =
    preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;

  return { preference, resolvedTheme, setPreference: setThemePreference };
}
