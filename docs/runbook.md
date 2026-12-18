# Runbook

For whoever runs the Movie Library container. It covers starting it, checking it, reading its
logs, upgrading, rolling back, backing up, resetting and fixing it.

One container does everything: a single Node process serves the API, the web app, the API docs
and the health probes on port 4100, and keeps its data in a SQLite file in the `/data` volume.
See [architecture.md](architecture.md) for how it is built and [../README.md](../README.md) for
the full configuration table.

Placeholders used below:

| Placeholder | Meaning                                                                             |
| ----------- | ----------------------------------------------------------------------------------- |
| `IMAGE_REF` | The image pinned by digest, `ghcr.io/<owner>/movie-library@sha256:<digest>`         |
| `<server>`  | The host name or address of the machine that runs the container                     |
| `<digest>`  | A `sha256:...` image digest, as printed in the CI job summary and the release notes |

## Run

`scripts/run-command.sh IMAGE_REF` prints the production command. It is the single definition of
how the container runs; CI puts its output in the job summary and in every release note.

```sh
docker run -d --name movielib \
  --restart unless-stopped --init \
  --cpus 1 --memory 512m --memory-swap 512m --pids-limit 128 \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m \
  --cap-drop ALL --security-opt no-new-privileges:true \
  --user 10001:10001 \
  -p 4100:4100 \
  -v movielib-data:/data \
  -e AI_API_URL -e AI_API_KEY -e ADMIN_PASSWORD \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  --stop-timeout 15 \
  IMAGE_REF
```

`-e NAME` without a value tells Docker to copy that variable from the shell that runs the
command. No value appears in the command, the shell history or the image. A variable that is not
set in the shell is not passed at all. Set the values first, in the same shell:

```sh
export AI_API_URL='http://<ai-host>:<port>'
export AI_API_KEY='<key>'
export ADMIN_PASSWORD='<a password of 12 to 128 characters>'
```

What the flags do:

| Flags                                                  | Why                                                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `--restart unless-stopped`                             | Comes back after a crash or a host reboot, not after `docker stop`                      |
| `--init`                                               | A small init process forwards `docker stop`'s SIGTERM to Node and reaps child processes |
| `--cpus 1 --memory 512m --memory-swap 512m`            | One core, 512 MB, no swap (memory and memory+swap are equal)                            |
| `--pids-limit 128`                                     | Bounds the number of processes and threads                                              |
| `--read-only --tmpfs /tmp:...,size=32m`                | The image cannot be modified; only `/data` (volume) and `/tmp` (32 MB in memory) can    |
| `--cap-drop ALL --security-opt no-new-privileges:true` | No Linux capabilities, no privilege gain through setuid binaries                        |
| `--user 10001:10001`                                   | The unprivileged user the image is built for; it owns only `/data`                      |
| `-v movielib-data:/data`                               | A named volume, so data survives a container being replaced                             |
| `--log-opt max-size=10m --log-opt max-file=3`          | Logs never take more than 30 MB                                                         |
| `--stop-timeout 15`                                    | `docker stop` waits 15 s for the graceful shutdown before it kills the process          |

`docker compose up --build` from a checkout runs the same image with the same limits
(`compose.yaml` mirrors this command). Use it for a local trial, not on the server: it sets a
known, local-only admin password and shows it on the login page.

## Environment variables

None is required. With none set, the container starts with AI search switched off and a generated
admin password (see [First start](#first-start)).

The variables an operator may want:

| Variable               | Default  | Meaning                                                                                                                                                                                                                      |
| ---------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_API_URL`           | unset    | Base URL of the AI endpoint, `http://` or `https://`. The app posts to `{AI_API_URL}/api/structured`. Needs `AI_API_KEY`                                                                                                     |
| `AI_API_KEY`           | unset    | Key for the AI endpoint, sent as `Authorization: Bearer`. Needs `AI_API_URL`. Never logged                                                                                                                                   |
| `ADMIN_PASSWORD`       | unset    | Password of `admin@demo.local`, 12 to 128 characters. Applied at every start when it differs from the stored one                                                                                                             |
| `REGISTRATION_ENABLED` | `true`   | `false` closes sign-up; the demo accounts still work                                                                                                                                                                         |
| `POSTERS`              | `remote` | `generated` replaces every Wikimedia poster with a drawn placeholder, so visitors' browsers load no third-party image                                                                                                        |
| `COOKIE_SECURE`        | `false`  | Only when HTTPS terminates in front of the app: the session cookie becomes `Secure` and is named `__Host-sid`, and HSTS and `upgrade-insecure-requests` are sent. Leave it off on plain HTTP: browsers would drop the cookie |
| `TRUST_PROXY`          | `false`  | `true` when exactly one reverse proxy sits in front: its `X-Forwarded-*` headers then give the client IP (rate limits) and host (CSRF origin check)                                                                          |
| `LOG_LEVEL`            | `info`   | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`                                                                                                                                                               |

The run command passes only the first three. To set another one, add it to the command, for
example `-e REGISTRATION_ENABLED=false` before `IMAGE_REF`.

Never set `ADMIN_PASSWORD_PUBLIC` on a public server: it makes `GET /api/v1/meta` and the login
page show the admin password. It exists for the local compose file only. The image itself sets
`NODE_ENV`, `HOST`, `PORT`, `DATA_DIR`, `WEB_DIST` and `NODE_OPTIONS`; do not override them. The
[README](../README.md) lists every variable.

Parsing rules:

- Booleans accept only `true`, `false`, `1` or `0`, in any case. Anything else is an error.
- An empty value (`NAME=`) counts as unset, so the default applies.
- `AI_API_URL` and `AI_API_KEY` come as a pair: one without the other is an error.
- Any invalid value stops the start with exit code 1 and one fatal log line,
  `Invalid environment variables: NAME, NAME`. It names the variables, never their values.

## What is in `/data`

| File         | What it is                                                                                |
| ------------ | ----------------------------------------------------------------------------------------- |
| `app.db`     | The SQLite database: catalog, accounts, sessions, ratings, reviews, watchlists, audit log |
| `app.db-wal` | SQLite's write-ahead log. Present while the app runs; emptied by the graceful shutdown    |
| `app.db-shm` | SQLite's shared-memory index of the WAL. Present while the app runs                       |

Nothing else is written there: there are no uploads. `app.db` was about 2.5 MB after the first
seed (measured on a development machine). After a checkpoint the WAL is truncated back to 16 MB if
it grew larger (`journal_size_limit`). Growth is bounded by design: at most 1,000 accounts, the
newest 5,000 audit entries, reviews of at most 4,000 characters, expired sessions deleted every
hour.

The directory is owned by user 10001 with mode 0700. Docker copies that owner into a new, empty
named volume the first time it is mounted.

To see the sizes while the app runs, an admin can call `GET /api/v1/admin/runtime`
(`database.fileBytes`, `database.walBytes`). From the host: `docker system df -v`.

## Health and readiness

Both are outside `/api/v1`, never rate limited and never logged.

`GET /health` is liveness: the process is up. It does not touch the database.

| Field     | Meaning                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `status`  | Always `ok`                                                                                          |
| `version` | `APP_VERSION` baked in at build time (`1.2.3` on a release, `edge` on `main`, `0.0.0-local` locally) |
| `gitSha`  | Commit the image was built from; `unknown` for a local build without it                              |
| `builtAt` | `BUILD_TIME` baked in at build time (CI uses the commit time); `unknown` for a local build           |
| `uptimeS` | Seconds since the process started                                                                    |

`GET /ready` is readiness: HTTP 200 when the app can serve, HTTP 503 with the same body when it
cannot.

| Field     | Meaning                                                                                                                                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`  | `ready` (200) or `starting` (503)                                                                                                                                                                                       |
| `db`      | `ok` when `SELECT 1` succeeded, `error` when the database could not be opened or read                                                                                                                                   |
| `seeded`  | `true` once the seed snapshot has been applied                                                                                                                                                                          |
| `ai`      | `live` when `AI_API_URL` and `AI_API_KEY` are set, `disabled` when they are not. (`fake`, a local stand-in, only appears outside production.) It reports configuration, not reachability: it does not call the endpoint |
| `version` | As in `/health`                                                                                                                                                                                                         |
| `gitSha`  | As in `/health`                                                                                                                                                                                                         |

The image's `HEALTHCHECK` runs `node healthcheck.mjs` inside the container. It requests
`http://127.0.0.1:4100/ready` with a 3 s timeout and fails on anything but a 2xx. Docker runs it
every 30 s with a 5 s timeout. During the first 30 s (the start period) it probes every 2 s and
failures do not count. Three failures in a row mark the container `unhealthy`. Docker reports
the status; it does not restart an unhealthy container by itself.

## Logs

```sh
docker logs movielib --since 30m
docker logs movielib | grep -E '"level":(50|60)'
```

The app writes one JSON object per line to stdout (pino). Docker keeps at most three files of
10 MB. `docker rm` deletes them with the container.

| Field                   | Meaning                                                                |
| ----------------------- | ---------------------------------------------------------------------- |
| `level`                 | 30 info, 40 warn, 50 error, 60 fatal                                   |
| `time`                  | ISO 8601, UTC                                                          |
| `pid`, `hostname`       | Process id and container id                                            |
| `context`               | The component, for example `SeedService`, `AiClient`, `ProblemDetails` |
| `msg`                   | The message                                                            |
| `reqId`                 | Request id, also sent back as the `X-Request-Id` response header       |
| `req.method`, `req.url` | Method and path. The query string is cut off                           |
| `res.statusCode`        | Status of the response                                                 |
| `responseTime`          | Milliseconds                                                           |
| `userId`, `role`        | Present when the request was signed in                                 |

Every request gets one `request completed` line, at `error` level for a 5xx, `info` otherwise.
Requests for the web app's static files, `/health`, `/ready` and `/docs` are not logged. An
error that becomes a 500 is logged once more by `ProblemDetails` with its stack trace and the
request id; the client only sees the request id.

What is never logged:

- Headers, query strings and bodies: the request serializer keeps only method, path and status.
- As a second line of defence, the `authorization` and `cookie` request headers, the
  `set-cookie` response header and any field named `password`, `currentPassword`, `newPassword`,
  `token` or `apiKey` (up to two levels deep) are redacted from every line.
- The AI client logs one line per call with its outcome, HTTP status and duration. It never logs
  the endpoint URL, the headers, the key or the endpoint's reply.

A client or proxy may send its own `X-Request-Id`. It is kept when it is 1 to 128 characters of
`A-Z a-z 0-9 . _ : -`; otherwise the app generates one.

Lines worth knowing:

| Message (start of `msg`)                                         | Level | Meaning                                                     |
| ---------------------------------------------------------------- | ----- | ----------------------------------------------------------- |
| `Seeded snapshot ...: 500 movies, ...`                           | info  | First start: the catalog was loaded                         |
| `Seed snapshot ... already applied (N ms)`                       | info  | Any later start                                             |
| `ADMIN_PASSWORD is not set, so admin@demo.local was created ...` | warn  | The one-time generated admin password                       |
| `ADMIN_PASSWORD changed: updated admin@demo.local ...`           | info  | A new `ADMIN_PASSWORD` was applied                          |
| `Listening on http://0.0.0.0:4100`                               | info  | Ready to accept requests; carries `version`, `gitSha`, `ai` |
| `Shutting down`                                                  | info  | SIGTERM or SIGINT received                                  |
| `AI call failed: kind=... status=... durationMs=...`             | warn  | One failed AI call                                          |
| `The AI endpoint rejected the API key; ...`                      | error | `AI_API_KEY` is wrong. Logged once per process              |
| `Invalid environment variables: ...`                             | fatal | Bad configuration; the process exits                        |

## First start

On a new, empty volume the app, in order:

1. creates `/data/app.db` and applies the SQL migrations;
2. seeds, in one transaction: 500 films, 3,248 people, 5,315 synthetic ratings and 56 sample
   reviews from the snapshot inside the image, plus the demo accounts. This took under a second
   on a development machine. Nothing is downloaded;
3. starts listening on port 4100. `/ready` answers 503 until the seed is committed.

In CI, under the production limits, the time from container start to the first 200 from `/ready`
was 2.0 s.

Later starts apply only migrations that are new and skip the catalog (the snapshot version is
recorded). Edits, deletions, accounts and reviews survive restarts and upgrades.

Demo accounts:

- The member (`member@demo.local`) and editor (`editor@demo.local`) are created once. Their
  passwords are public by design: they are in the repository and on the login page.
- Thirty synthetic critic accounts own the generated ratings and reviews. They are disabled and
  nobody can sign in as them.
- The admin is `admin@demo.local`. Its password is never in the image or the repository.

Admin password rules:

| Situation                                     | What happens                                                                                                                  |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_PASSWORD` set, first start             | The admin is created with it                                                                                                  |
| `ADMIN_PASSWORD` set, later start, same value | Nothing changes                                                                                                               |
| `ADMIN_PASSWORD` set, later start, new value  | The stored password is replaced and every admin session is ended                                                              |
| `ADMIN_PASSWORD` unset, first start           | A random 24-character password is generated and printed once, as a warn line, after the seed commits. It is never shown again |
| `ADMIN_PASSWORD` unset, later start           | The admin keeps its current password                                                                                          |

To read the generated password right after the first start:

```sh
docker logs movielib 2>&1 | grep 'generated password'
```

It is lost when the log rotates past 30 MB or the container is removed. If it is lost, see
[Forgotten admin password](#troubleshooting).

## Stop and start

```sh
docker stop movielib
docker start movielib
```

`docker stop` sends SIGTERM. The app stops accepting connections, lets requests in flight finish,
aborts an AI call in progress, then checkpoints the WAL into `app.db` and closes the database. If
that takes more than 10 s the app exits anyway; Docker kills it after 15 s. An abrupt stop is
still safe: SQLite's WAL makes every committed transaction durable.

`docker restart` keeps the environment the container was created with. Changing a variable
means removing the container and running the command again (the data volume stays).

## Upgrade

Every image is pinned by digest. The release notes give the digest and the full command.

```sh
docker pull IMAGE_REF
docker stop movielib && docker rm movielib
# then the run command above, with the new IMAGE_REF
```

The volume is reused as it is. Migrations run at start and are additive. Take a backup first
(see [Backup](#backup)) if the release notes mention a schema change.

Check the result from outside: `gitSha` in `/health` must be the commit named in the release
notes (see [Verify from outside](#verify-from-outside)).

## Roll back

The same three steps with the previous digest. Each release note lists the previous release's
digest, and old images are never deleted from the registry, so it can always be pulled again.

```sh
docker pull ghcr.io/<owner>/movie-library@<previous digest>
docker stop movielib && docker rm movielib
# then the run command with the previous IMAGE_REF
```

There are no down-migrations. An older image applies nothing it does not know and starts on the
newer schema. That works as long as the newer migrations only added tables or nullable columns.
If a release ever changes the schema in a way the older image cannot read, roll back by
restoring the backup taken before the upgrade. At the time of writing every migration (`0000` to
`0002`) ships in the first image, so no upgrade has crossed a migration yet.

## Backup

The Docker commands in this section and in [Restore](#restore) have not yet been run against the
real container: Docker was not available on the machine where this runbook was written. The
backup snippet itself was tested against a copy of the database.

Online backup, while the app runs. It uses SQLite's backup API through the app's own driver, so
the copy is consistent even if a write happens during it:

```sh
docker exec movielib node -e "const Database = require('better-sqlite3'); const db = new Database('/data/app.db', { fileMustExist: true }); db.backup('/data/backup.db').then(() => { db.close(); console.log('backup written'); });"
docker cp movielib:/data/backup.db ./movielib-backup.db
docker exec movielib rm /data/backup.db
```

Cold backup, with a short downtime. The graceful stop folds the WAL into `app.db`, so the one
file is complete:

```sh
docker stop movielib
docker cp movielib:/data/app.db ./movielib-backup.db
docker start movielib
```

Do not copy `app.db` alone from a running container: recent commits may still be only in
`app.db-wal`.

`GET /api/v1/admin/export` (admin) downloads the data as JSON, without e-mail addresses,
password hashes, sessions or the audit log. It is an export for inspection, not a backup: there
is no import.

## Restore

```sh
docker stop movielib
docker run --rm -i --user 10001:10001 -v movielib-data:/data --entrypoint sh IMAGE_REF -c 'cat > /data/app.db.new && rm -f /data/app.db-wal /data/app.db-shm && mv /data/app.db.new /data/app.db' < movielib-backup.db
docker start movielib
```

The file is streamed through a one-off container that runs as user 10001, so it lands owned by
the app's user. `docker cp` into the volume is not used: the copied file would be owned by root,
and the app could not write to it. The old `-wal` and `-shm` files are deleted so that SQLite
does not replay a log that belongs to the previous database. Use the same `IMAGE_REF` the
container runs.

## Reset demo data

Without downtime, as an admin: `POST /api/v1/admin/reset-demo`. In one audited transaction it
deletes the catalog, all ratings, reviews and watchlists, every account that is not a demo
account or an admin, and every session except the caller's, then seeds again. The demo accounts
keep their passwords, admins and the caller are kept, and the audit log is kept (it records a
`demo.reset` entry).

```sh
read -rs ADMIN_PW
curl -s -c admin.jar -X POST http://<server>:4100/api/v1/auth/login \
  -H 'X-Requested-With: XMLHttpRequest' -H 'Content-Type: application/json' \
  -d "{\"email\":\"admin@demo.local\",\"password\":\"$ADMIN_PW\"}"
curl -s -b admin.jar -X POST http://<server>:4100/api/v1/admin/reset-demo \
  -H 'X-Requested-With: XMLHttpRequest' -o /dev/null -w '%{http_code}\n'
rm admin.jar
```

The last call prints `204` on success. `read -rs` keeps the password out of the shell history.

Full wipe, back to a first start:

```sh
docker stop movielib && docker rm movielib
docker volume rm movielib-data
# then the run command
```

If `ADMIN_PASSWORD` is unset, this generates a new admin password (read it from the log).

## Resources

The first three rows were measured in CI on ubuntu-24.04 under the production limits (1 CPU,
512 MB, read-only root, non-root user); the data size on a development machine. The other rows
are limits set by the image or the run command.

| Measure                                                | Value                                               | Limit or budget                          |
| ------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------- |
| Image size, uncompressed                               | 303 MB                                              | CI fails above 450 MB                    |
| Cold start, container start to first 200 from `/ready` | 2.0 s, seeding included                             | CI fails above 30 s                      |
| Peak memory (cgroup `memory.peak`)                     | 95 MiB                                              | CI fails above 400 MiB; limit 512        |
| Node heap                                              | capped at 256 MB                                    | `NODE_OPTIONS=--max-old-space-size=256`  |
| Password hashing                                       | at most 2 concurrent argon2id hashes of 19 MiB each | a semaphore in the app                   |
| Logs                                                   | at most 30 MB                                       | 3 files of 10 MB                         |
| Processes and threads                                  | at most 128                                         | `--pids-limit 128`                       |
| `/tmp`                                                 | at most 32 MB                                       | tmpfs, in memory                         |
| Data                                                   | about 2.5 MB after the first seed                   | see [What is in /data](#what-is-in-data) |

The peak memory figure is measured right after the first start (seeding included), not under
load: CI does not run a load test yet.

Disk: plan for the image, one previous image kept for rollback, the data and 30 MB of logs.

## Network

Inbound: TCP 4100, plain HTTP.

Outbound: only the AI endpoint, and only when `AI_API_URL` is set and a signed-in user asks the AI
helper. Nothing at first start or at any other time: the film data is inside the image, fonts
are bundled, there is no telemetry and no e-mail. Poster images are loaded by visitors' browsers
directly from Wikimedia (`upload.wikimedia.org` and `thumb.wikimedia.org`), never by the server. `docker pull` reaches the
registry, but that is the operator's Docker, not the app.

## Verify from outside

```sh
curl -s http://<server>:4100/health
curl -s -i http://<server>:4100/ready
EXPECTED_SHA=<commit from the release notes> scripts/smoke.sh http://<server>:4100
```

`gitSha` in `/health` must be the released commit. `scripts/smoke.sh` needs bash, curl and node.
It only sends GET requests, so it is safe against the live server. Today it checks `/health`
(and the commit, when `EXPECTED_SHA` is set), `/ready` and `/docs`.

The image's provenance can be checked by anyone:

```sh
gh attestation verify oci://IMAGE_REF --repo <owner>/movie-library
```

## Troubleshooting

| Symptom                                                            | Likely cause and what to do                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container `unhealthy`                                              | The probe's last outputs: `docker inspect --format '{{json .State.Health}}' movielib`. A line such as `unhealthy: GET http://127.0.0.1:4100/ready returned 503` means the app runs but is not ready (next rows); `unhealthy: GET http://127.0.0.1:4100/ready failed: fetch failed (ECONNREFUSED)` means it is not listening. Then read `docker logs movielib` |
| `/ready` answers 503, `status: starting`, `seeded: false`          | The seed has not committed. Normal for the first seconds. If it stays, look for an error from `SeedService` in the log                                                                                                                                                                                                                                        |
| `/ready` answers 503, `db: error`                                  | The database cannot be opened or read. Check that the volume is mounted at `/data` and owned by 10001, and that the disk is not full                                                                                                                                                                                                                          |
| Container exits at once with `Invalid environment variables: NAME` | A value is invalid (a boolean other than true/false/1/0, a malformed URL, an `ADMIN_PASSWORD` under 12 characters, or only one of `AI_API_URL` and `AI_API_KEY`). Fix the named variable and run again                                                                                                                                                        |
| `port is already allocated`                                        | Something else uses 4100, often an older container: `docker ps -a`. Remove it or publish another host port (`-p 8080:4100`)                                                                                                                                                                                                                                   |
| `The container name "/movielib" is already in use`                 | The old container still exists: `docker rm movielib` (the volume stays)                                                                                                                                                                                                                                                                                       |
| AI notice `ai_disabled`                                            | `AI_API_URL` and `AI_API_KEY` were not passed. `/ready` shows `ai: disabled`. Export both and recreate the container                                                                                                                                                                                                                                          |
| AI notice `ai_unavailable`                                         | The endpoint was unreachable, answered 5xx, 404 or 400, or rejected the key (401/403). A rejected key is logged once at error level (`Check AI_API_KEY`). Each failed call logs `AI call failed: kind=... status=...`                                                                                                                                         |
| AI notice `ai_timeout`                                             | No answer within 70 s, or the endpoint answered 504                                                                                                                                                                                                                                                                                                           |
| AI notice `ai_busy`                                                | The app's own global quota (6 calls a minute, 250 a day) is spent, the endpoint answered 429 (the app then stops calling for its `Retry-After`, or 60 s), or more than 3 queries were waiting or one waited over 10 s. The answer carries `Retry-After`                                                                                                       |
| AI notice `ai_invalid`                                             | The model's answer could not be used. Occasional ones are expected; many in a row suggest the endpoint changed its reply format                                                                                                                                                                                                                               |
| AI counters                                                        | `GET /api/v1/admin/runtime` (admin) shows `ai.mode`, `calls`, `failures`, `cacheHits`, `queued`, `fallbacks`, `lastCallAt`, `lastDurationMs`                                                                                                                                                                                                                  |
| 500 responses with a `requestId`, disk errors in the log           | Disk full or the volume is read-only. Check `docker system df` and free space on the host; remove unused images with `docker image prune`. Logs are already capped at 30 MB and the WAL at 16 MB after checkpoints. Find the error with `docker logs movielib \| grep <requestId>`                                                                            |
| Forgotten admin password                                           | Export a new `ADMIN_PASSWORD` (12 to 128 characters), then `docker stop movielib && docker rm movielib` and run the command again. The start replaces the stored password and ends the admin's sessions. `docker restart` is not enough: it keeps the old environment                                                                                         |
| 429 on sign-in or sign-up                                          | Sign-in allows 5 attempts a minute per IP and e-mail address, sign-up 3 accounts an hour per IP; the response carries `Retry-After`. Behind a reverse proxy without `TRUST_PROXY=true`, every visitor shares the proxy's IP. The counters are in memory and reset on restart                                                                                  |
| Sign-up refused with 403                                           | `REGISTRATION_ENABLED=false`, or the server holds 1,000 accounts                                                                                                                                                                                                                                                                                              |
| Posters missing for everyone                                       | Visitors' browsers cannot reach Wikimedia, or Wikimedia changed a URL. The app draws a placeholder for every failed image. `POSTERS=generated` uses placeholders everywhere                                                                                                                                                                                   |

## Remove completely

```sh
docker rm -f movielib && docker volume rm movielib-data
```

This deletes the container, its logs and all data.
