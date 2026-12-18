/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// In development the API runs separately (`pnpm --filter @movielib/api dev`); the dev server
// forwards these paths to it so the browser sees a single origin, as in production.
const API_ORIGIN = 'http://localhost:4100';

/**
 * Adds `<link rel="preload">` tags for the two font files to the built index.html, so the
 * browser fetches them in parallel with the CSS instead of after it. Build only: the dev server
 * serves fonts from node_modules with unhashed names.
 */
function preloadFonts(fileNamePatterns: RegExp[]): Plugin {
  let base = '/';
  return {
    name: 'movielib:preload-fonts',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        const fontFiles = Object.keys(context.bundle ?? {}).filter((fileName) =>
          fileNamePatterns.some((pattern) => pattern.test(fileName)),
        );
        return fontFiles.map((fileName) => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            href: `${base}${fileName}`,
            as: 'font',
            type: 'font/woff2',
            crossorigin: '',
          },
          injectTo: 'head',
        }));
      },
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    preloadFonts([
      /fraunces-latin-wght-normal-.*\.woff2$/,
      /instrument-sans-latin-wght-normal-.*\.woff2$/,
    ]),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': API_ORIGIN,
      '/docs': API_ORIGIN,
      '/health': API_ORIGIN,
      '/ready': API_ORIGIN,
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
