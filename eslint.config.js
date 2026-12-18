// ESLint flat config for the whole monorepo. Rules are the plugins' recommended sets only;
// formatting is Prettier's job, so eslint-config-prettier switches off conflicting rules last.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist/',
    '**/coverage/',
    '.claude/',
    'playwright-report/',
    'test-results/',
    'packages/api-client/src/schema.d.ts',
  ]),

  js.configs.recommended,
  tseslint.configs.recommended,

  {
    // Code that runs in Node: the API, scripts and tool configs.
    files: ['apps/api/**/*.ts', '**/*.{js,mjs,cjs}', '**/*.config.ts'],
    languageOptions: { globals: globals.node },
  },

  {
    // The React app.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: { globals: globals.browser },
  },

  prettier,
);
