import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite's built-in TypeScript transform does not emit decorator metadata, which NestJS
  // needs for constructor injection. SWC compiles the TypeScript files instead; it reads
  // `experimentalDecorators` and `emitDecoratorMetadata` from tsconfig.json.
  plugins: [swc.vite()],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    // Integration tests boot a Nest app and hash with argon2; the 5 s default fails on a busy machine.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
