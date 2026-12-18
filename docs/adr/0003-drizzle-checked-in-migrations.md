# 0003. Drizzle ORM and checked-in SQL migrations

Status: Accepted

Date: 2026-12-18

## Context

The schema has to be readable in review, versioned with the code, and applied the same way in
tests, in local runs and on the reviewer's server, where nobody can run a migration by hand. Some
of it, the FTS5 index and its triggers, cannot be expressed by any TypeScript ORM.

## Decision

- [schema.ts](../../apps/api/src/db/schema.ts) is the single description of the tables, written
  with Drizzle's SQLite builder. Every fixed value set has a CHECK constraint; NOT NULL is the
  default; timestamps are unix milliseconds with defaults computed by SQLite.
- `pnpm --filter @movielib/api db:generate` runs drizzle-kit and writes a new SQL file to
  [apps/api/migrations](../../apps/api/migrations). The SQL files are committed and reviewed like
  code. Existing migrations are never edited.
- Two migrations are hand-written: `0001_movies_fts.sql` (the FTS5 table and its three triggers)
  and `0002_genres.sql` (the 18 genres with fixed ids, which a test compares with `GENRES` in
  [domain.ts](../../apps/api/src/common/domain.ts)).
- CHECK constraints name columns bare (`year`, not `"movies"."year"`): drizzle-kit qualifies them
  otherwise, and a qualified name breaks when it rebuilds a table under a temporary name.
- Tables are not declared `STRICT`: drizzle-kit cannot express it, and the table rebuilds it
  generates for some ALTERs would drop it silently. The CHECK constraints cover the cases that
  matter.
- The app applies pending migrations when it opens the database
  ([connection.ts](../../apps/api/src/db/connection.ts), Drizzle's `migrate`), before the seed
  runs. Migrations are meant to be additive only, so that an older image can still open the
  database after a rollback. No test checks that rule yet.
- Most queries use Drizzle's query builder. The catalog list is plain SQL text with `?`
  parameters ([movie-list-sql.ts](../../apps/api/src/modules/movies/movie-list-sql.ts)), because
  it needs FTS5, bm25 and row-value comparisons, and so that the exact statement can be unit
  tested and checked with `EXPLAIN QUERY PLAN`.

## Consequences

Good:

- The SQL that runs is the SQL in the repository. A reviewer reads
  [0000_init.sql](../../apps/api/migrations/0000_init.sql) to see every table, index and
  constraint.
- Start-up is the only deployment step: a new image migrates its own volume.
- Drizzle stays close to SQL; there is no runtime query engine and no generated client.

Costs:

- No STRICT typing: SQLite's type affinity applies where no CHECK constraint guards a column.
- Migrations run at start with no separate step, so a broken migration stops the container
  from becoming ready. It fails fast (the start-up exits non-zero) rather than serving.
- No down migrations. Rollback relies on migrations being additive; a destructive change would
  need a backup first.
- drizzle-kit is a pre-1.0 tool (0.31); its output is reviewed rather than trusted.

## Alternatives considered

- Prisma: its newest major line was a release candidate when the stack was chosen, and it adds
  a query engine to the image.
- Raw SQL everywhere: more code to review for the simple CRUD queries, and no typed results.
