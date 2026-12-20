CREATE TABLE `review_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`review_id` text NOT NULL,
	`provider` text NOT NULL,
	`requested_by` text NOT NULL,
	`state` text NOT NULL,
	`remote_id` text,
	`pages` text,
	`report` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`review_id`) REFERENCES `document_reviews`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jobs_by_review` ON `review_jobs` (`review_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `review_settings` ADD `repeat_fee` text;
--> statement-breakpoint
DROP TRIGGER IF EXISTS staff_reprice;
--> statement-breakpoint
CREATE TRIGGER staff_reprice AFTER UPDATE ON review_settings
WHEN OLD.fee IS NOT NEW.fee OR OLD.currency != NEW.currency OR OLD.repeat_fee IS NOT NEW.repeat_fee
BEGIN
  UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)), state='stale'
  WHERE service='staff' AND state='quoted';
END;
