// The container build runs scripts/precompress-web.mjs on the SPA build; this runs it the same
// way, as a separate process, on a temporary directory.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../scripts/precompress-web.mjs',
);

function run(...args: string[]): string {
  // stderr piped, not inherited: a failure's message (which includes it) is what the test checks.
  return execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', stdio: 'pipe' });
}

/** Every file below `dir`, as sorted forward-slash paths relative to it. */
function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

describe('scripts/precompress-web.mjs', () => {
  let dir: string;
  const appJs = `export const rows = ${JSON.stringify(Array.from({ length: 300 }, (_, i) => `row ${i}`))};`;
  const nestedJson = JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => ({ id: i })) });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'movielib-precompress-'));
    mkdirSync(join(dir, 'assets', 'data'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), `<!doctype html>${'<p>text</p>'.repeat(200)}`);
    writeFileSync(join(dir, 'assets', 'app-abc123.js'), appJs);
    writeFileSync(join(dir, 'assets', 'data', 'list.json'), nestedJson);
    // Too small to be worth it.
    writeFileSync(join(dir, 'theme-init.js'), "document.documentElement.dataset.theme = 'dark';");
    // Already compressed formats.
    writeFileSync(join(dir, 'assets', 'font.woff2'), Buffer.alloc(4096, 1));
    writeFileSync(join(dir, 'assets', 'poster.png'), Buffer.alloc(4096, 2));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes smaller .br and .gz copies of the text files over 1 kB, recursively', () => {
    const output = run(dir);

    expect(listFiles(dir)).toEqual([
      'assets/app-abc123.js',
      'assets/app-abc123.js.br',
      'assets/app-abc123.js.gz',
      'assets/data/list.json',
      'assets/data/list.json.br',
      'assets/data/list.json.gz',
      'assets/font.woff2',
      'assets/poster.png',
      'index.html',
      'index.html.br',
      'index.html.gz',
      'theme-init.js',
    ]);
    const original = readFileSync(join(dir, 'assets', 'app-abc123.js'));
    const br = readFileSync(join(dir, 'assets', 'app-abc123.js.br'));
    const gz = readFileSync(join(dir, 'assets', 'app-abc123.js.gz'));
    expect(br.length).toBeLessThan(original.length);
    expect(gz.length).toBeLessThan(original.length);
    expect(brotliDecompressSync(br).toString()).toBe(appJs);
    expect(gunzipSync(gz).toString()).toBe(appJs);

    // The size table lists each compressed file and a total.
    expect(output).toMatch(/^file\s+original\s+brotli\s+gzip$/m);
    expect(output).toMatch(/^assets\/app-abc123\.js\s+[\d.]+ kB\s+[\d.]+ kB\s+[\d.]+ kB$/m);
    expect(output).toMatch(/^total\s/m);
  });

  it('is idempotent: a second run changes nothing and compresses no copy', () => {
    const before = new Map(listFiles(dir).map((file) => [file, readFileSync(join(dir, file))]));

    run(dir);

    const after = listFiles(dir);
    expect(after).toEqual([...before.keys()]);
    for (const file of after) {
      expect(readFileSync(join(dir, file)).equals(before.get(file) as Buffer)).toBe(true);
    }
  });

  it('fails with a usage message without a directory', () => {
    expect(() => run()).toThrow(/Usage: node scripts\/precompress-web\.mjs <dist-dir>/);
    expect(() => run(join(dir, 'missing'))).toThrow(/Usage/);
  });
});
