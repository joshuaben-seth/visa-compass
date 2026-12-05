CREATE TABLE `catalogue_run_changes` (
	`run` text NOT NULL,
	`external_id` text NOT NULL,
	`kind` text NOT NULL,
	`pathway_id` text NOT NULL,
	`title` text NOT NULL,
	`country` text NOT NULL,
	`fields` text NOT NULL,
	PRIMARY KEY(`run`, `external_id`),
	FOREIGN KEY (`run`) REFERENCES `catalogue_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `catalogue_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`pages` integer DEFAULT 0 NOT NULL,
	`retries` integer DEFAULT 0 NOT NULL,
	`last_retry` text,
	`retry_at` integer,
	`reason` text,
	`records` integer,
	FOREIGN KEY (`provider`) REFERENCES `visa_providers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `catalogue_runs_created` ON `catalogue_runs` (`created_at`,`id`);