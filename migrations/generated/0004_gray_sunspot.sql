ALTER TABLE `catalogue_runs` ADD `checklist_model` text;--> statement-breakpoint
ALTER TABLE `catalogue_runs` ADD `checklist_items` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `catalogue_runs` ADD `checklist_failures` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `catalogue_runs` ADD `checklist_issue` text;--> statement-breakpoint
ALTER TABLE `visa_providers` ADD `checklist_model` text;--> statement-breakpoint
ALTER TABLE `visa_sources` ADD `checklist` text;