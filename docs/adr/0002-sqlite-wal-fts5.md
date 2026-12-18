# 0002. SQLite with WAL and FTS5, behind a repository seam

Status: Accepted

Date: 2026-12-18

## Context

The app runs as one container on the reviewer's server (see [ADR 0001](0001-single-container.md)).
A database server in a second container is not available. The data is small: 500 films, about
3,250 people, a few thousand ratings, and a database file of a few MB. Writes are rare and come
from a handful of reviewers. Search must handle titles, overviews and credit names, ignore case
and accents, and match the word being typed as a prefix.

## Decision

SQLite through better-sqlite3, one connection per process, opened by
[database.service.ts](../../apps/api/src/db/database.service.ts). The file is `/data/app.db` in
the container. The pragmas are in [connection.ts](../../apps/api/src/db/connection.ts):

| Pragma                        | Why                                                          |
| ----------------------------- | ------------------------------------------------------------ |
| `journal_mode = WAL`          | Readers do not block the writer                              |
| `synchronous = NORMAL`        | Safe with WAL: a power cut may lose the last commits only    |
| `foreign_keys = ON`           | Cascades and references are enforced                         |
| `busy_timeout = 5000`         | A second connection (a backup) waits instead of failing      |
| `cache_size = -8000`          | 8 MB page cache, inside the memory budget                    |
| `journal_size_limit = 16 MiB` | The WAL file is truncated back after checkpoints (2 GB disk) |

On shutdown the connection runs `optimize` and `wal_checkpoint(TRUNCATE)`, then closes.

Full-text search is an FTS5 external-content table, `movies_fts`, over title, original title,
overview and `people_text` (director and cast names). Three triggers keep it in step with
`movies` ([0001_movies_fts.sql](../../apps/api/migrations/0001_movies_fts.sql)). The tokenizer is
`unicode61 remove_diacritics 2`, so "amelie" finds "Amélie". User text never reaches `MATCH`
directly: [fts-query.ts](../../apps/api/src/common/search/fts-query.ts) keeps letters and digits
only, quotes every token and adds `*` to the last one.

The seam for a later move: only the repositories in `src/modules/*/*.repository.ts`, the DB
module, the seeder and the test factories are meant to import Drizzle or the schema (comment at
the top of [schema.ts](../../apps/api/src/db/schema.ts)). Controllers, services and DTOs work
with plain objects.

## Consequences

Good:

- No second process, no network hop, no credentials. Queries take microseconds.
- The database is one file: backup is a file copy, reset is deleting the volume.
- Tests run against real SQLite files in temporary folders, never a mock.

Costs:

- One writer at a time and one instance only. Horizontal scaling is not possible.
- A move to Postgres is real work, not a config change. It would touch the schema, the
  migrations, every repository, the FTS query (bm25 and `MATCH` become `tsvector` and
  `ts_rank`), and also the services: better-sqlite3 transactions are synchronous, and services
  call `database.transaction((tx) => ...)` with synchronous callbacks.
- The seam is not complete: `common/auth/session.service.ts` and `common/audit/audit.service.ts`
  also import Drizzle and the schema.
- NOCASE collation, used by the title sort, the language filter and name lookups, folds ASCII
  letters only.

## Alternatives considered

- Postgres in the same container: a second server process inside 512 MB, plus its own
  supervision. It is the production choice once there is more than one instance.
- An in-memory store reloaded from the snapshot: loses accounts, ratings and reviews on every
  restart.
