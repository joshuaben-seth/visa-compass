CREATE TABLE `access_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`pathway_limit` integer,
	`preparation_limit` integer DEFAULT 1 NOT NULL
);
