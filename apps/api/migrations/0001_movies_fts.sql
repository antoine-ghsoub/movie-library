-- Full-text index over movies (hand-written: drizzle-kit does not model FTS5).
--
-- External-content table: the text lives in `movies`, the index stores only tokens, and the
-- three triggers below keep the index in step with every insert, update and delete.
-- - unicode61 remove_diacritics 2: case- and accent-insensitive ("amelie" finds "Amélie").
-- - prefix='2 3': extra prefix indexes so that type-ahead queries ("bla*") stay cheap.
--
-- Soft-deleted movies stay in the index on purpose (restoring one needs no re-index).
-- Every search query joins `movies` and filters `deleted_at IS NULL`, so they never show up.
--
-- User text never reaches MATCH directly: see common/search/fts-query.ts.
CREATE VIRTUAL TABLE `movies_fts` USING fts5(
	title,
	original_title,
	overview,
	people_text,
	content = 'movies',
	content_rowid = 'id',
	tokenize = 'unicode61 remove_diacritics 2',
	prefix = '2 3'
);
--> statement-breakpoint
CREATE TRIGGER `movies_fts_after_insert` AFTER INSERT ON `movies` BEGIN
	INSERT INTO movies_fts (rowid, title, original_title, overview, people_text)
	VALUES (new.id, new.title, new.original_title, new.overview, new.people_text);
END;
--> statement-breakpoint
CREATE TRIGGER `movies_fts_after_delete` AFTER DELETE ON `movies` BEGIN
	INSERT INTO movies_fts (movies_fts, rowid, title, original_title, overview, people_text)
	VALUES ('delete', old.id, old.title, old.original_title, old.overview, old.people_text);
END;
--> statement-breakpoint
-- Fires only when an indexed column changes, so rating and popularity updates skip the index.
CREATE TRIGGER `movies_fts_after_update` AFTER UPDATE OF title, original_title, overview, people_text ON `movies` BEGIN
	INSERT INTO movies_fts (movies_fts, rowid, title, original_title, overview, people_text)
	VALUES ('delete', old.id, old.title, old.original_title, old.overview, old.people_text);
	INSERT INTO movies_fts (rowid, title, original_title, overview, people_text)
	VALUES (new.id, new.title, new.original_title, new.overview, new.people_text);
END;
--> statement-breakpoint
-- Indexes rows that existed before this migration (none on a fresh database; harmless).
INSERT INTO movies_fts (movies_fts) VALUES ('rebuild');
