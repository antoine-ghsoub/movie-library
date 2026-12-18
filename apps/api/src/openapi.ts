/**
 * Writes the OpenAPI document to the path given as the first argument, without opening a port.
 * Usage (from apps/api, after a build): node dist/openapi.js <output-file>
 *
 * Keys are sorted recursively so the file only changes when the API contract changes.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp, createOpenApiDocument } from './app.setup.js';

/** Returns a copy of `value` whose object keys are in sorted order, at every depth. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    // Default sort compares UTF-16 code units, so the order does not depend on the locale.
    for (const key of Object.keys(source).sort()) {
      sorted[key] = sortKeys(source[key]);
    }
    return sorted;
  }
  return value;
}

async function main(): Promise<void> {
  const outputArg = process.argv[2];
  if (!outputArg) {
    throw new Error('Usage: node dist/openapi.js <output-file>');
  }

  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  configureApp(app);
  const document = createOpenApiDocument(app);
  await app.close();

  const outputPath = resolve(outputArg);
  writeFileSync(outputPath, `${JSON.stringify(sortKeys(document), null, 2)}\n`);
  console.log(`OpenAPI document written to ${outputPath}`);
}

await main();
