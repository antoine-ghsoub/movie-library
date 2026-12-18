import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { API_OWNED_PATHS, isUnderAny } from './paths.js';

/** Vite's hashed output: a changed file gets a new name, so it can be cached forever. */
const IMMUTABLE = 'public, max-age=31536000, immutable';
/** index.html and the other root files keep their names: revalidate (ETag) on every use. */
const REVALIDATE = 'no-cache';

/**
 * Compressed copies written next to the files at build time by scripts/precompress-web.mjs,
 * in order of preference. Nothing is compressed at runtime: the container has one CPU.
 */
const ENCODINGS = [
  { coding: 'br', suffix: '.br' },
  { coding: 'gzip', suffix: '.gz' },
] as const;
type Encoding = (typeof ENCODINGS)[number];

/** Headers set before handing the file to res.sendFile(), removed again if sending fails. */
const FILE_HEADERS = ['Cache-Control', 'Content-Encoding', 'Content-Type', 'Vary'];

/** The SPA build directory, or null when WEB_DIST is unset or holds no index.html. */
export function findSpaRoot(webDist: string | null): string | null {
  return webDist !== null && existsSync(join(webDist, 'index.html')) ? webDist : null;
}

/**
 * Express middleware serving the built SPA from `root`, for GET and HEAD outside the API's paths:
 *
 * - an existing file is sent, precompressed when the client accepts it;
 * - a path without an extension, from a client that accepts HTML, gets index.html, so the SPA's
 *   router can handle deep links such as /movies/42 (history fallback);
 * - anything else (a missing /assets/x.js, /x.png) falls through to Nest's problem+json 404.
 */
export function createStaticSite(root: string): RequestHandler {
  const indexFile = join(root, 'index.html');

  return (request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      next();
      return;
    }
    if (isUnderAny(request.path, API_OWNED_PATHS)) {
      next();
      return;
    }
    const filePath = resolveInside(root, request.path);
    if (filePath === null) {
      next();
      return;
    }

    void (async () => {
      if (await isFile(filePath)) {
        await sendStatic(request, response, next, filePath, cacheControlFor(root, filePath));
      } else if (extname(filePath) === '' && request.accepts('html')) {
        await sendStatic(request, response, next, indexFile, REVALIDATE);
      } else {
        next();
      }
    })().catch(next);
  };
}

/**
 * Maps a URL path to a file path inside `root`, or null when it must not be served: malformed
 * percent-encoding, a NUL byte, a path that resolves outside `root` (`..`, `..%2f`, backslashes,
 * drive letters), or a hidden file or directory (`.env`, `.git/`).
 */
export function resolveInside(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) {
    return null;
  }

  const filePath = resolve(root, `.${decoded}`);
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    return null;
  }
  const segments = relative(root, filePath).split(sep);
  if (segments.some((segment) => segment.startsWith('.'))) {
    return null;
  }
  return filePath;
}

/** Content codings the client accepts (listed with q > 0) in an Accept-Encoding header. */
export function acceptedEncodings(header: string | undefined): Set<string> {
  const accepted = new Set<string>();
  for (const entry of (header ?? '').split(',')) {
    const [coding = '', ...params] = entry.split(';').map((part) => part.trim().toLowerCase());
    const quality = params.find((param) => param.startsWith('q='));
    if (coding !== '' && (quality === undefined || Number(quality.slice(2)) > 0)) {
      accepted.add(coding);
    }
  }
  return accepted;
}

function cacheControlFor(root: string, filePath: string): string {
  return relative(root, filePath).split(sep)[0] === 'assets' ? IMMUTABLE : REVALIDATE;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Sends `filePath`, or its precompressed copy when one exists and the client accepts it. The
 * server's preference (br, then gzip) wins over the order the client lists them in.
 *
 * res.sendFile() handles HEAD, ETag/Last-Modified revalidation (304) and ranges; it keeps the
 * Content-Type set here, so a .br copy is still served as the original file's type.
 */
async function sendStatic(
  request: Request,
  response: Response,
  next: NextFunction,
  filePath: string,
  cacheControl: string,
): Promise<void> {
  const copies = await Promise.all(
    ENCODINGS.map(async (encoding) =>
      (await isFile(filePath + encoding.suffix)) ? encoding : null,
    ),
  );
  const available = copies.filter((encoding): encoding is Encoding => encoding !== null);
  const accepted = acceptedEncodings(request.get('Accept-Encoding'));
  const chosen = available.find((encoding) => accepted.has(encoding.coding));

  response.setHeader('Cache-Control', cacheControl);
  response.type(extname(filePath));
  if (available.length > 0) {
    // Caches must key on Accept-Encoding: the same URL has several representations.
    response.vary('Accept-Encoding');
  }
  if (chosen) {
    response.setHeader('Content-Encoding', chosen.coding);
  }

  response.sendFile(
    chosen ? filePath + chosen.suffix : filePath,
    // `dotfiles` also looks at the folders the app itself is installed in, so a checkout under a
    // dot-folder answered 404 for every page. Hidden files in the request path are refused above.
    { cacheControl: false, dotfiles: 'allow' },
    (error) => {
      // Nothing to do once sent, or when the client went away.
      if (!error || response.headersSent || (error as SendError).code === 'ECONNABORTED') {
        return;
      }
      for (const name of FILE_HEADERS) {
        response.removeHeader(name);
      }
      // The file vanished after the check above: answer like any other missing path.
      next((error as SendError).status === 404 ? undefined : error);
    },
  );
}

/** res.sendFile() reports failures as http-errors (with `status`) or Node errors (with `code`). */
interface SendError extends Error {
  status?: number;
  code?: string;
}
