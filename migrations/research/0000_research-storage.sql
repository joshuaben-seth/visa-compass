CREATE TABLE IF NOT EXISTS `drafts` (
	`key` text PRIMARY KEY NOT NULL,
	`data` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `events` (
	`at` integer,
	`message` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `job` (
	`id` integer PRIMARY KEY NOT NULL,
	`data` text
);
