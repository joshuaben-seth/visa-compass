ALTER TABLE `visa_providers` ADD `refresh_count` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `visa_providers` ADD `refresh_period` text DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE `visa_providers` ADD `next_import_at` integer DEFAULT 0 NOT NULL;