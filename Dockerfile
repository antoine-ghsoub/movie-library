# syntax=docker/dockerfile:1
#
# The production image: one Node process serving the API, the built React app, /docs and the
# health probes on port 4100, with SQLite in the /data volume.
#
#   docker build --platform linux/amd64 -t movielib:local .     (or: docker compose up --build)
#
# Stages:
#   node     the pinned base image, shared by every stage below
#   deps     downloads every package in the lockfile (no source code yet, so it caches well)
#   build    installs offline, builds web and API, assembles the production tree in /out/app
#   runtime  the shipped image: Node, /out/app copied to /app, nothing else from the build
#
# The image is built for linux/amd64 only (the target server's platform). Nothing is downloaded
# when the container starts: every file the app needs is in the image or in /data.

# node:22.24.0-bookworm-slim, pinned by the digest of its multi-platform index (looked up on
# 2026-12-18). The digest is what Docker uses; the tag is there for humans and for Dependabot,
# which proposes tag and digest updates together. Debian (glibc) rather than Alpine (musl),
# because the prebuilt native modules we load are tested most on glibc.
FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS node


# --- Build tooling: pnpm through corepack ---------------------------------------------------
FROM node AS base
# Corepack reads the exact pnpm version from the `packageManager` field of package.json
# (pnpm@10.34.10) and downloads it on first use. pnpm 11+ cannot be started by the corepack
# bundled with Node 22, which is why the repository stays on pnpm 10.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
WORKDIR /src


# --- deps: download packages from the lockfile only -----------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# `pnpm fetch` reads only the lockfile, so this layer is rebuilt only when dependencies change,
# not on every source edit. The package store it fills stays inside this layer on purpose
# (no cache mount): the build stage installs with --offline, and GitHub's layer cache does not
# keep cache mounts, so a cached layer here with an empty cache mount would leave that offline
# install without packages.
RUN pnpm fetch


# --- build: install, compile, assemble the production tree ----------------------------------
FROM deps AS build
COPY . .

# Same lockfile, nothing new to download: --offline proves the deps layer is complete.
RUN pnpm install --frozen-lockfile --offline

RUN pnpm --filter @movielib/web run build \
 && pnpm --filter @movielib/api run build

# Brotli and gzip copies of the SPA's text assets, made once here so the server never compresses
# on a request (it has one CPU core); it picks the .br or .gz file by Accept-Encoding.
RUN node scripts/precompress-web.mjs apps/web/dist

# A self-contained copy of the API package with production dependencies only. pnpm 10's deploy
# derives a lockfile for the API from the workspace lockfile and installs exactly that, so it
# works --offline. It only runs with inject-workspace-packages=true (workspace dependencies
# copied instead of symlinked, since a symlink to a sibling package cannot be shipped). The API
# depends on no workspace package, so the setting changes nothing in its tree; it is set for
# this command only, leaving pnpm-workspace.yaml and the development install as they are.
# (The alternative, `deploy --legacy`, re-resolves every dependency and needs registry
# metadata, which an offline build does not have.)
RUN pnpm --config.inject-workspace-packages=true --filter @movielib/api \
    deploy --prod --offline /deploy/api

# Assemble exactly the runtime layout (see the runtime contract in the comments below):
#   /out/app/{package.json, node_modules, dist, public, migrations, seed, healthcheck.mjs}
# Files are picked one by one instead of copying the deploy output, so no source, tests or
# tool configs reach the image. migrations/ and seed/ are created empty when the API does not
# have them yet, so the image layout does not depend on which features have landed.
RUN <<'EOF'
set -eu
mkdir -p /out/app/migrations /out/app/seed
mv /deploy/api/package.json /deploy/api/node_modules /out/app/
cp -R apps/api/dist /out/app/dist
cp -R apps/web/dist /out/app/public
cp apps/api/healthcheck.mjs /out/app/healthcheck.mjs
if [ -d apps/api/migrations ]; then cp -R apps/api/migrations/. /out/app/migrations/; fi
if [ -d apps/api/seed ]; then cp -R apps/api/seed/. /out/app/seed/; fi
EOF

# Remove files the running app never reads (measured on the deployed tree):
# - better-sqlite3 ships the SQLite C sources (deps/, src/, ~10 MB) and prebuilt binaries for
#   eight platforms (~17 MB). The install script is skipped (pnpm-workspace.yaml), so nothing is
#   compiled; only prebuilds/linux-x64.node is loaded. The self-test below fails the build if
#   that binary is missing or broken.
# - TypeScript (~24 MB) is an optional peer dependency of @nestjs/swagger, used only by its
#   build-time compiler plugin (@nestjs/swagger/plugin), which the app never imports. pnpm links
#   it because the workspace has TypeScript installed. Deleting it leaves dangling symlinks,
#   which the last command removes.
RUN <<'EOF'
set -eu
cd /out/app
sqlite_dir=$(node -p "require('node:path').dirname(require.resolve('better-sqlite3/package.json'))")
rm -rf "$sqlite_dir/deps" "$sqlite_dir/src" "$sqlite_dir/binding.gyp"
find "$sqlite_dir/prebuilds" -type f ! -name 'linux-x64.node' -delete
rm -rf node_modules/.pnpm/typescript@*
find node_modules -xtype l -delete
EOF


# --- runtime: the shipped image ---------------------------------------------------------------
FROM node AS runtime

# - The app never runs a package manager, so npm, npx, corepack and yarn are removed: less to
#   attack and nothing for vulnerability scanners to flag. (This does not shrink the image; the
#   files stay in the base layer underneath.)
# - User and group 10001 own nothing but /data. The app's own files stay owned by root and
#   read-only to it, even if the container is started without --read-only.
# - /data must exist and belong to 10001 before VOLUME: Docker copies this directory's owner and
#   mode into a new, empty named volume the first time it is mounted.
RUN <<'EOF'
set -eu
rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
  /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
groupadd --gid 10001 app
useradd --uid 10001 --gid 10001 --no-log-init --no-create-home --home-dir /nonexistent \
  --shell /usr/sbin/nologin app
mkdir /data
chown 10001:10001 /data
chmod 0700 /data
EOF

# Runtime contract with the API: the API package root is /app (entry dist/main.js), the SPA is
# in /app/public, and the app writes only to /data (database) and /tmp. The heap cap keeps Node
# well inside the 512 MB container limit, leaving room for memory outside the V8 heap, SQLite's
# page cache, argon2 and the healthcheck process.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4100 \
    DATA_DIR=/data \
    WEB_DIST=/app/public \
    NODE_OPTIONS=--max-old-space-size=256

WORKDIR /app
COPY --from=build /out/app /app

# Build-time self-test, run as the runtime user against the final tree: load both native
# modules (SQLite with an FTS5 query, argon2 hash and verify), then check that the files the
# app needs are readable and /data is writable. A missing, wrong-platform or unreadable binary
# fails the build here instead of the deployment. The script is mounted from the build context
# for this step only, so it is not part of the image.
USER 10001:10001
RUN --mount=type=bind,source=scripts/image-selftest.mjs,target=/tmp/image-selftest.mjs \
    node /tmp/image-selftest.mjs /app linux-x64 \
 && test -r dist/main.js && test -r healthcheck.mjs && test -r public/index.html \
 && test -d migrations && test -d seed && test -w /data

VOLUME /data
EXPOSE 4100

# Docker marks the container unhealthy after three failed probes in a row. The probe is a Node
# script (the image has no curl) that asks /ready with a short timeout. While the app starts
# (migrations, seeding), probes run every 2 s for up to 30 s without counting as failures.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
    CMD ["node", "healthcheck.mjs"]

# Exec form: Node is the container's main process (or the child of --init) and receives SIGTERM
# from `docker stop` directly; no shell or package manager sits in between.
ENTRYPOINT ["node", "dist/main.js"]

# Build metadata last: these values change on every commit, and declaring them here keeps every
# layer above cacheable. They are passed by CI (and by compose.yaml, with local defaults).
ARG APP_VERSION=0.0.0-dev
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown
ARG SOURCE_URL=""
ENV APP_VERSION=${APP_VERSION} \
    GIT_SHA=${GIT_SHA} \
    BUILD_TIME=${BUILD_TIME}
# OCI labels: shown by `docker inspect` and on the GitHub package page. The licence covers the
# code; the film data and poster links keep their own terms (see the README).
LABEL org.opencontainers.image.title="movie-library" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Movie library: NestJS API and React app in one container, SQLite data in /data." \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_TIME}" \
      org.opencontainers.image.source="${SOURCE_URL}"
