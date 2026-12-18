# 0007. Keyset pagination for every list

Status: Accepted

Date: 2026-12-18

## Context

The catalog is browsed with infinite scroll, while editors add, edit and delete movies and members
rate them. With `OFFSET`, a row inserted or deleted before the current position shifts every
later page: the next page repeats or skips movies. `OFFSET n` also makes SQLite read and throw
away `n` rows.

## Decision

Every list endpoint (movies, watchlist, a movie's reviews, the moderation queue, admin users, the
audit log) returns `{ items, nextCursor, total }` and takes `cursor` and `limit` (default 24, at
most 60). Shared code is in [cursor.ts](../../apps/api/src/common/pagination/cursor.ts) and
[page.ts](../../apps/api/src/common/pagination/page.ts).

- The cursor is opaque to the client: base64url of `{ "s": sort, "v": value, "id": id }`, the
  sort key and the position of the last row of the previous page. It is not signed: editing it
  only moves around in public data. It is validated field by field, at most 1,200 characters,
  and bound as a parameter, never spliced into SQL.
- The sort is part of the cursor. A cursor sent with a different sort is a 400 with a
  `cursor` field error, so changing the sort always starts from the first page. For movies, the
  value must also have the type of the sort column
  ([keyset-cursor.ts](../../apps/api/src/modules/movies/keyset-cursor.ts)).
- The repository fetches `limit + 1` rows. The extra row only proves there is a next page, so
  the last page has `nextCursor: null` instead of a cursor to an empty page.
- The next page is one row-value comparison, `(sort column, id) > (?, ?)` (or `<` for a
  descending sort), with the id as tie-breaker in the same direction. Each sort has a matching
  `(column, id)` index on `movies` ([schema.ts](../../apps/api/src/db/schema.ts)), so SQLite
  reads `limit + 1` index entries and stops, with no sort step
  ([movie-list-sql.ts](../../apps/api/src/modules/movies/movie-list-sql.ts)). A test checks this
  with `EXPLAIN QUERY PLAN` ([query-plan.test.ts](../../apps/api/test/movies/query-plan.test.ts)).
- Title sort: the `movies_title_idx` index is `(title COLLATE NOCASE, id)`. The keyset condition
  puts `COLLATE NOCASE` on the bound value, not on the column:
  `(m.title, m.id) > (? COLLATE NOCASE, ?)`. Written on the column, SQLite scanned the index
  from the start instead of seeking to the cursor. The query-plan test expects an index `SEARCH`
  step (a seek) for every sort's next page, so it fails if the slow form comes back.
- Relevance sort: bm25 scores depend on statistics of the whole index, so any insert or edit
  shifts every score, and a score stored in the cursor no longer falls between the same two rows.
  The keyset condition looks up the cursor row's current score in the same query and continues
  after it. The stored score is only a fallback when that row no longer matches. A test inserts
  movies in the middle of a walk and checks that nothing is skipped or repeated
  ([pagination.test.ts](../../apps/api/test/movies/pagination.test.ts)).
- `total` is a separate `COUNT(*)` with the same filters. Both statements run back to back on
  the one synchronous connection, so the count matches the page.

## Consequences

Good:

- Infinite scroll never repeats or skips a row, whatever happens between two pages.
- The cost of a page does not grow with its depth.
- One response shape for every list, so the SPA has one infinite-query pattern.

Costs:

- No "jump to page 7". The UI can only go forward from the start.
- `total` still costs a count over the filtered rows on every page.
- Each new sort needs its own index and a test of its plan.
- A cursor becomes invalid when the sort changes; clients must be ready to restart from the
  first page on a 400.

## Alternatives considered

- `LIMIT/OFFSET`: simpler, but repeats and skips under concurrent changes, and slows with depth.
- Signed cursors: they would only stop clients from skipping around in data they can read
  anyway.
