# Architecture decision records

Each record below explains one decision that shapes the code: the situation that forced a
choice (Context), what was chosen (Decision), and what it costs and gains (Consequences),
sometimes with the alternatives that were rejected. Records are short and point to the files that
implement them. Status is `Proposed`, `Accepted`, `Superseded by NNNN` or `Deprecated`; a record
is never rewritten after the fact, a new one replaces it. The trade-offs are summarised in
[DECISIONS.md](../../DECISIONS.md) and the system as a whole in
[architecture.md](../architecture.md).

| No.                                           | Decision                                                               | Status   | Summary                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| [0001](0001-single-container.md)              | One container serving the API, the SPA, the API docs and the probes    | Accepted | One Node process on port 4100 serves everything; SQLite lives in the same container         |
| [0002](0002-sqlite-wal-fts5.md)               | SQLite with WAL and FTS5, behind a repository seam                     | Accepted | One file database with full-text search; only repositories should touch Drizzle             |
| [0003](0003-drizzle-checked-in-migrations.md) | Drizzle ORM and checked-in SQL migrations                              | Accepted | Schema in TypeScript, reviewed SQL migrations applied at start, two written by hand         |
| [0004](0004-server-side-sessions.md)          | Opaque server-side sessions instead of JWT                             | Accepted | Random token in an HttpOnly cookie, SHA-256 in the database, argon2id with a cap of 2       |
| [0005](0005-plain-http-hosting.md)            | Running on a plain-HTTP origin                                         | Accepted | Cookie flags, header-based CSRF check, strict CSP, no secure-context APIs, a visible notice |
| [0006](0006-deny-by-default-roles.md)         | Three roles, deny-by-default guards and the authorisation matrix test  | Accepted | Every route declares its level; a test calls all of them as every kind of caller            |
| [0007](0007-keyset-pagination.md)             | Keyset pagination for every list                                       | Accepted | Opaque cursors bound to the sort; no repeats or gaps while the data changes                 |
| [0008](0008-ai-search-helper.md)              | AI search as an optional server-side helper with a rule-based fallback | Accepted | One call at a time, quotas, cache, validated output, and a plain search when anything fails |
| [0009](0009-seed-from-snapshot.md)            | Seed from a committed snapshot, with synthetic ratings                 | Accepted | 500 films from Wikidata and Wikipedia in the repository; no network at start                |
| [0010](0010-delivery-as-published-image.md)   | Delivery ends at a published, attested image                           | Accepted | CI builds, tests, attests and publishes; the host runs one pinned command                   |
