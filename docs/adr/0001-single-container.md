# 0001. One container serving the API, the SPA, the API docs and the probes

Status: Accepted

Date: 2026-12-18

## Context

The reviewer's server runs exactly one container: linux/amd64, non-root, 1 CPU, 512 MB of
memory, plain HTTP on port 4100, no host folders and no outbound internet except one AI endpoint.
Nobody on our side has a shell on that server. The challenge brief asks for a React front end, a
Node API and Docker.

A second container (nginx for static files, or a separate database) is not available, and a
reverse proxy inside the same container would mean a process supervisor and two processes
sharing 512 MB.

## Decision

One Node 22 process does everything:

- `/api/v1/*`: the NestJS REST API ([app.setup.ts](../../apps/api/src/app.setup.ts)).
- `/docs`: Swagger UI and the raw document at `/docs/openapi.json`, generated from the code.
- `/health` and `/ready`: probes outside the version prefix
  ([health.controller.ts](../../apps/api/src/modules/health/health.controller.ts)).
- everything else: the built React app from `/app/public`, served by a small Express middleware
  ([static-site.ts](../../apps/api/src/platform/static-site.ts)). It sends precompressed `.br` or
  `.gz` copies made at build time ([precompress-web.mjs](../../scripts/precompress-web.mjs)),
  caches hashed assets for a year, revalidates `index.html`, and answers extension-less paths
  with `index.html` so deep links work. Paths the API owns never fall through to the SPA.
- any path nothing handled: a `problem+json` 404, never an HTML page
  ([not-found.ts](../../apps/api/src/platform/not-found.ts)).

The SQLite database lives in the `/data` volume of the same container (see
[ADR 0002](0002-sqlite-wal-fts5.md)). The image's `HEALTHCHECK` runs
[healthcheck.mjs](../../apps/api/healthcheck.mjs), a Node script that calls `/ready`, because the
image has no curl. The [Dockerfile](../../Dockerfile) builds both apps in one multi-stage build
and ships only the production tree.

## Consequences

Good:

- One image, one port, one run command ([run-command.sh](../../scripts/run-command.sh)). The
  operator needs nothing else.
- Same origin for the SPA and the API: no CORS at all, which the CSRF design relies on (see
  [ADR 0005](0005-plain-http-hosting.md)).
- `compose.yaml` and CI run the exact image the server runs, under the same limits.

Costs:

- Front end and back end are released together. A text change in the SPA means a new image.
- Node serves static files on the one CPU. Precompression and long-lived caching keep that cheap,
  but a CDN or nginx would do it better.
- The API and the SPA cannot scale separately, and the app cannot run more than one instance (the
  database and the in-memory rate limits are per process).
- `@nestjs/serve-static` is still listed in `apps/api/package.json` but is not used; the custom
  middleware replaced it.

## Alternatives considered

- nginx in front of Node in the same container: two processes, a supervisor, more memory, and
  no gain at this traffic.
- Static hosting for the SPA elsewhere: the reviewer's server is the only host, and a second
  origin would need CORS and cross-site cookies.
