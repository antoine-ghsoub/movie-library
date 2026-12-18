// Runs before every web test file (see `test.setupFiles` in vite.config.ts).
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { toast } from 'sonner';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { installBrowserApiStubs } from './mocks/browser-apis';
import {
  installIntersectionObserver,
  resetIntersectionObservers,
} from './mocks/intersection-observer';
import { installMatchMedia, resetMediaFeatures } from './mocks/match-media';
import { server } from './server';

// Pages are lazy route chunks: the first visit in a test file loads and transforms their
// modules, which can outlast Testing Library's default 1 s wait (findBy, waitFor) when the API
// and web suites run at the same time, as in `pnpm verify`.
configure({ asyncUtilTimeout: 3000 });

installMatchMedia();
installIntersectionObserver();
installBrowserApiStubs();

// Pages are lazy routes: the first findBy* in a file waits for them to load cold, which takes
// longer than the 1 s default while every test file transforms modules at once.
configure({ asyncUtilTimeout: 3000 });

// Mock API: a request with no handler fails (as a network error, with an "[MSW] Error" line in
// the output) instead of reaching the network. MSW 3 calls this option onUnhandledFrame; MSW 2
// called it onUnhandledRequest.
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));

afterEach(() => {
  // Vitest globals are off, so Testing Library cannot register its automatic cleanup.
  cleanup();
  // Sonner keeps toasts in a module-level store and shows them to the next Toaster that mounts.
  toast.dismiss();
  server.resetHandlers();
  resetMediaFeatures();
  resetIntersectionObservers();
  window.localStorage.clear();
  document.documentElement.className = '';
  document.documentElement.removeAttribute('style');
  document.title = '';
});

afterAll(() => server.close());
