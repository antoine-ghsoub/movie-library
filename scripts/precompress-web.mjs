// Writes a Brotli (.br) and a gzip (.gz) copy next to every compressible file of a built web
// app, so that the API can serve them without compressing at runtime (the container has one CPU).
// Run at image build time, after the SPA build:
//
//   node scripts/precompress-web.mjs <dist-dir>
//
// Idempotent: the copies are rewritten with identical bytes, and .br/.gz files are never
// compressed again. Zero dependencies (node:zlib).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** Text formats worth compressing. Images and fonts (woff2) are compressed already. */
const COMPRESSIBLE = new Set(['.js', '.css', '.html', '.svg', '.json', '.txt', '.map']);

/** Below this, compression saves less than the extra response bytes and work cost. */
const MIN_BYTES = 1024;

function compressBrotli(data) {
  return brotliCompressSync(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  });
}

function compressGzip(data) {
  return gzipSync(data, { level: 9 });
}

/** Every file below `dir`, recursively. */
function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

/**
 * Compresses the eligible files below `dir`. A copy is only written when it is smaller than the
 * original. Returns one row per eligible file, for the size table.
 */
function precompress(dir) {
  const rows = [];
  for (const file of listFiles(dir)) {
    if (!COMPRESSIBLE.has(extname(file)) || statSync(file).size < MIN_BYTES) {
      continue;
    }
    const data = readFileSync(file);
    const name = relative(dir, file).split(sep).join('/');
    const row = { file: name, original: data.length, br: null, gz: null };
    for (const [key, compress] of [
      ['br', compressBrotli],
      ['gz', compressGzip],
    ]) {
      const compressed = compress(data);
      if (compressed.length < data.length) {
        writeFileSync(`${file}.${key}`, compressed);
        row[key] = compressed.length;
      }
    }
    rows.push(row);
  }
  return rows;
}

function formatBytes(bytes) {
  return bytes === null ? '-' : `${(bytes / 1024).toFixed(1)} kB`;
}

function printTable(rows) {
  const width = Math.max('file'.length, ...rows.map((row) => row.file.length));
  const line = (file, ...sizes) =>
    `${file.padEnd(width)}  ${sizes.map((size) => size.padStart(10)).join('  ')}`;
  console.log(line('file', 'original', 'brotli', 'gzip'));
  for (const row of rows) {
    console.log(line(row.file, ...[row.original, row.br, row.gz].map(formatBytes)));
  }
  // A file without a copy is served as is, so it counts with its original size.
  const total = (key) => rows.reduce((sum, row) => sum + (row[key] ?? row.original), 0);
  console.log(line('total', ...['original', 'br', 'gz'].map((key) => formatBytes(total(key)))));
}

function main() {
  const dir = process.argv[2];
  if (!dir || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    console.error('Usage: node scripts/precompress-web.mjs <dist-dir>');
    process.exit(1);
  }
  const rows = precompress(dir);
  printTable(rows);
  console.log(`Precompressed ${rows.length} file(s) in ${dir}`);
}

main();
