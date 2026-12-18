CREATE TABLE `app_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`actor_id` integer,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` integer,
	`diff` text,
	`request_id` text,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `audit_log_actor_idx` ON `audit_log` (`actor_id`,`id`);--> statement-breakpoint
CREATE INDEX `audit_log_action_idx` ON `audit_log` (`action`,`id`);--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `genres` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `genres_name_unique` ON `genres` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `genres_slug_unique` ON `genres` (`slug`);--> statement-breakpoint
CREATE TABLE `movie_credits` (
	`movie_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`movie_id`, `role`, `position`),
	FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "movie_credits_role_check" CHECK(role in ('director', 'cast')),
	CONSTRAINT "movie_credits_position_check" CHECK(position >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `movie_credits_person_once` ON `movie_credits` (`movie_id`,`role`,`person_id`);--> statement-breakpoint
CREATE INDEX `movie_credits_person_idx` ON `movie_credits` (`person_id`,`role`);--> statement-breakpoint
CREATE TABLE `movie_genres` (
	`movie_id` integer NOT NULL,
	`genre_id` integer NOT NULL,
	PRIMARY KEY(`movie_id`, `genre_id`),
	FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`genre_id`) REFERENCES `genres`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `movie_genres_genre_idx` ON `movie_genres` (`genre_id`,`movie_id`);--> statement-breakpoint
CREATE TABLE `movies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`original_title` text,
	`year` integer NOT NULL,
	`runtime_minutes` integer,
	`overview` text NOT NULL,
	`poster_url` text,
	`poster_width` integer,
	`poster_height` integer,
	`poster_license` text,
	`language` text,
	`country` text,
	`imdb_id` text,
	`wikidata_id` text,
	`wikipedia_url` text,
	`popularity` integer DEFAULT 0 NOT NULL,
	`rating_avg` real DEFAULT 0 NOT NULL,
	`rating_count` integer DEFAULT 0 NOT NULL,
	`people_text` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "movies_title_length" CHECK(length(title) between 1 and 200),
	CONSTRAINT "movies_year_range" CHECK(year between 1888 and 2100),
	CONSTRAINT "movies_runtime_positive" CHECK(runtime_minutes is null or runtime_minutes > 0),
	CONSTRAINT "movies_poster_license_check" CHECK(poster_license is null or poster_license in ('free', 'non-free')),
	CONSTRAINT "movies_popularity_check" CHECK(popularity >= 0),
	CONSTRAINT "movies_rating_avg_range" CHECK(rating_avg between 0 and 10),
	CONSTRAINT "movies_rating_count_check" CHECK(rating_count >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `movies_wikidata_id_unique` ON `movies` (`wikidata_id`);--> statement-breakpoint
CREATE INDEX `movies_popularity_idx` ON `movies` (`popularity`,`id`);--> statement-breakpoint
CREATE INDEX `movies_year_idx` ON `movies` (`year`,`id`);--> statement-breakpoint
CREATE INDEX `movies_title_idx` ON `movies` ("title" collate nocase,`id`);--> statement-breakpoint
CREATE INDEX `movies_rating_idx` ON `movies` (`rating_avg`,`id`);--> statement-breakpoint
CREATE INDEX `movies_created_idx` ON `movies` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `movies_language_idx` ON `movies` (`language`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`wikidata_id` text,
	CONSTRAINT "people_name_length" CHECK(length(name) between 1 and 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `people_wikidata_id_unique` ON `people` (`wikidata_id`);--> statement-breakpoint
CREATE INDEX `people_name_idx` ON `people` ("name" collate nocase);--> statement-breakpoint
CREATE TABLE `ratings` (
	`user_id` integer NOT NULL,
	`movie_id` integer NOT NULL,
	`score` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`user_id`, `movie_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ratings_score_range" CHECK(score between 1 and 10)
);
--> statement-breakpoint
CREATE INDEX `ratings_movie_idx` ON `ratings` (`movie_id`);--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`movie_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'visible' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "reviews_body_length" CHECK(length(body) between 1 and 4000),
	CONSTRAINT "reviews_status_check" CHECK(status in ('visible', 'hidden'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_user_movie_unique` ON `reviews` (`user_id`,`movie_id`);--> statement-breakpoint
CREATE INDEX `reviews_movie_created_idx` ON `reviews` (`movie_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `reviews_status_created_idx` ON `reviews` (`status`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`expires_at` integer NOT NULL,
	`last_seen_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`disabled_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT "users_email_lowercase" CHECK(email = lower(email)),
	CONSTRAINT "users_display_name_length" CHECK(length(display_name) between 1 and 50),
	CONSTRAINT "users_role_check" CHECK(role in ('member', 'editor', 'admin')),
	CONSTRAINT "users_is_demo_check" CHECK(is_demo in (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_role_idx` ON `users` (`role`,`id`);--> statement-breakpoint
CREATE TABLE `watchlist_items` (
	`user_id` integer NOT NULL,
	`movie_id` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`user_id`, `movie_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`movie_id`) REFERENCES `movies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `watchlist_items_user_created_idx` ON `watchlist_items` (`user_id`,`created_at`,`movie_id`);--> statement-breakpoint
CREATE INDEX `watchlist_items_movie_idx` ON `watchlist_items` (`movie_id`);