// Native-module self-test, run by the Dockerfile while building the runtime image:
//
//   node image-selftest.mjs <app-dir> [<expected-platform>]     e.g. /app linux-x64
//
// It loads the two native modules from <app-dir>/node_modules exactly as the app resolves them
// and exercises them: SQLite with an FTS5 full-text query, argon2 with a hash and a verify.
// A missing binary, a binary for the wrong platform or libc, or a SQLite build without FTS5
// throws here and fails `docker build`, instead of failing on the server at the first request.
//
// Locally, against a `pnpm deploy` output: node scripts/image-selftest.mjs <deploy-dir>
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [appDir, expectedPlatform] = process.argv.slice(2);
if (!appDir) {
  console.error('usage: node image-selftest.mjs <app-dir> [<expected-platform>]');
  process.exit(2);
}

// The image is built and tested for one platform only; refuse to produce anything else.
const platform = `${process.platform}-${process.arch}`;
if (expectedPlatform && platform !== expectedPlatform) {
  throw new Error(`built on ${platform}, expected ${expectedPlatform}`);
}

// Resolve packages from the app's node_modules, not from this script's folder.
const require = createRequire(resolve(appDir, 'package.json'));

const Database = require('better-sqlite3');
const db = new Database(':memory:');
db.exec('CREATE VIRTUAL TABLE movies_fts USING fts5(title)');
db.prepare('INSERT INTO movies_fts (title) VALUES (?), (?)').run('Arrival', 'Blade Runner');
const match = db.prepare('SELECT title FROM movies_fts WHERE movies_fts MATCH ?').get('arriv*');
if (match?.title !== 'Arrival') {
  throw new Error(`FTS5 query returned ${JSON.stringify(match)}`);
}
const { version: sqliteVersion } = db.prepare('SELECT sqlite_version() AS version').get();
db.close();

const argon2 = require('@node-rs/argon2');
const hash = await argon2.hash('image self-test');
if (!(await argon2.verify(hash, 'image self-test')) || (await argon2.verify(hash, 'wrong'))) {
  throw new Error('argon2 verify gave the wrong answer');
}

console.log(
  `image self-test passed: ${platform}, node ${process.version}, sqlite ${sqliteVersion} (fts5), argon2id`,
);
