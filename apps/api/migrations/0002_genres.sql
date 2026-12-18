-- The fixed genre list (reference data). Must match GENRES in src/common/domain.ts, which a
-- test checks. Ids are explicit so that every database numbers the genres the same way.
INSERT INTO `genres` (`id`, `name`, `slug`) VALUES
	(1, 'Action', 'action'),
	(2, 'Adventure', 'adventure'),
	(3, 'Animation', 'animation'),
	(4, 'Comedy', 'comedy'),
	(5, 'Crime', 'crime'),
	(6, 'Documentary', 'documentary'),
	(7, 'Drama', 'drama'),
	(8, 'Family', 'family'),
	(9, 'Fantasy', 'fantasy'),
	(10, 'History', 'history'),
	(11, 'Horror', 'horror'),
	(12, 'Music', 'music'),
	(13, 'Mystery', 'mystery'),
	(14, 'Romance', 'romance'),
	(15, 'Science Fiction', 'science-fiction'),
	(16, 'Thriller', 'thriller'),
	(17, 'War', 'war'),
	(18, 'Western', 'western');
