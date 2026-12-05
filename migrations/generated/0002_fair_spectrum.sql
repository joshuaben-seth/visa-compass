-- D1 always enforces foreign keys. Defer checks while rebuilding the parent.
-- Preserve the one cascading child table before DROP TABLE fires its cascade.
PRAGMA defer_foreign_keys=ON;
CREATE TABLE __saved_member_pathway_history AS SELECT * FROM member_pathway_history;
DROP VIEW IF EXISTS visible_pathways;
DROP VIEW IF EXISTS current_visa_sources;
DROP TRIGGER IF EXISTS catalogue_sales;--> statement-breakpoint
CREATE TABLE `__new_pathways` (
	`id` text PRIMARY KEY NOT NULL,
	`country` text NOT NULL,
	`country_code` text NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`summary` text NOT NULL,
	`eligibility` text NOT NULL,
	`requirements` text NOT NULL,
	`source` text NOT NULL,
	`fees` text NOT NULL,
	`timing` text NOT NULL,
	`published` integer DEFAULT (0) NOT NULL,
	`reviewed_on` text NOT NULL,
	`revision` integer DEFAULT (1) NOT NULL,
	`archived` integer DEFAULT (0) NOT NULL,
	`ai_enabled` integer DEFAULT (0) NOT NULL,
	`ai_validated_at` text,
	`ai_validated_revision` integer,
	`ai_checked_at` text,
	`ai_status` text,
	`facts` text DEFAULT ('{}') NOT NULL,
	`research_evidence` text,
	`image_id` text,
	`passport_countries` text DEFAULT ('[]') NOT NULL,
	`imported` integer DEFAULT (0) NOT NULL,
	`import_version` text,
	`editor_override` integer DEFAULT (0) NOT NULL,
	FOREIGN KEY (`image_id`) REFERENCES `pathway_images`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pathways_check_1" CHECK(category IN ('Study','Work','Visit','Digital nomad','Residency','Citizenship')),
	CONSTRAINT "pathways_check_2" CHECK(published IN (0,1)),
	CONSTRAINT "pathways_check_3" CHECK(archived IN (0,1)),
	CONSTRAINT "pathways_check_4" CHECK(ai_enabled IN (0,1))
);
--> statement-breakpoint
INSERT INTO `__new_pathways`("id", "country", "country_code", "title", "category", "summary", "eligibility", "requirements", "source", "fees", "timing", "published", "reviewed_on", "revision", "archived", "ai_enabled", "ai_validated_at", "ai_validated_revision", "ai_checked_at", "ai_status", "facts", "research_evidence", "image_id", "passport_countries", "imported", "import_version", "editor_override") SELECT "id", "country", "country_code", "title", "category", "summary", "eligibility", "requirements", "source", "fees", "timing", "published", "reviewed_on", "revision", "archived", "ai_enabled", "ai_validated_at", "ai_validated_revision", "ai_checked_at", "ai_status", "facts", "research_evidence", "image_id", "passport_countries", "imported", "import_version", "editor_override" FROM `pathways`;--> statement-breakpoint
DROP TABLE `pathways`;--> statement-breakpoint
ALTER TABLE `__new_pathways` RENAME TO `pathways`;--> statement-breakpoint
INSERT OR IGNORE INTO member_pathway_history SELECT * FROM __saved_member_pathway_history;
DROP TABLE __saved_member_pathway_history;
PRAGMA defer_foreign_keys=OFF;--> statement-breakpoint
CREATE INDEX `published_cards` ON `pathways` (`country`,`title`) WHERE published=1 AND archived=0;--> statement-breakpoint
ALTER TABLE `visa_providers` ADD `purposes` text DEFAULT ('["Study","Work","Visit","Digital nomad","Residency","Citizenship"]') NOT NULL;
CREATE TRIGGER directory_insert AFTER INSERT ON pathways WHEN NEW.published=1 AND NEW.archived=0
BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER directory_delete AFTER DELETE ON pathways WHEN OLD.published=1 AND OLD.archived=0
BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER directory_edit AFTER UPDATE OF id,title,country,country_code,category,summary,image_id,published,archived ON pathways
WHEN (OLD.published=1 AND OLD.archived=0) OR (NEW.published=1 AND NEW.archived=0)
BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER review_title AFTER UPDATE OF title ON pathways WHEN OLD.title<>NEW.title
BEGIN UPDATE users SET review_version=lower(hex(randomblob(16))) WHERE id IN (SELECT user_id FROM validation_requests WHERE pathway_id=NEW.id); END;
UPDATE visa_providers SET purposes='["Visit"]' WHERE id='sherpa';
INSERT INTO visa_providers(id,purposes) VALUES ('govuk','["Visit","Work","Study"]'),('nomadterminal','["Digital nomad"]');
CREATE VIEW current_visa_sources AS SELECT s.*,p.enabled,p.checked_at FROM visa_sources s
 JOIN visa_providers p ON p.id=s.provider AND p.active_run=s.run
 WHERE s.needs_mapping=0 AND EXISTS (SELECT 1 FROM json_each(p.purposes) WHERE value=json_extract(s.payload,'$.category'))
 AND coalesce(json_extract(s.payload,'$.effective'),'')<=strftime('%Y-%m-%d','now') AND s.expires>strftime('%Y-%m-%dT%H:%M:%fZ','now');
CREATE VIEW visible_pathways AS SELECT p.* FROM pathways p WHERE p.published=1 AND p.archived=0
 AND (p.imported=0 OR EXISTS (SELECT 1 FROM current_visa_sources s WHERE s.pathway_id=p.id));
CREATE TRIGGER catalogue_sales AFTER UPDATE OF active_run,enabled,purposes ON visa_providers BEGIN
 UPDATE directory_version SET token=lower(hex(randomblob(16)));
 UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),state='stale'
 WHERE service!='staff' AND state IN ('quoted','checkout') AND offer_id IN
 (SELECT o.id FROM visa_offers o JOIN pathways p ON p.id=o.pathway_id WHERE
 (p.imported=1 AND NOT EXISTS (SELECT 1 FROM current_visa_sources s WHERE s.pathway_id=p.id AND s.enabled=1))
 OR (NEW.id='opaige' AND NOT EXISTS (SELECT 1 FROM json_each(NEW.purposes) WHERE value=p.category)));
END;
