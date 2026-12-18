// drizzle-kit configuration: `pnpm --filter @movielib/api db:generate` writes a new SQL migration
// to migrations/ from the changes in src/db/schema.ts. Migrations are applied by the app at start.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './migrations',
  strict: true,
  verbose: true,
});
