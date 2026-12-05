CREATE TABLE IF NOT EXISTS `quota` (
	`id` integer PRIMARY KEY NOT NULL,
	`used` integer NOT NULL,
	`expires` integer NOT NULL
);
