CREATE TABLE `enabled_countries` (
	`code` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
DROP VIEW visible_pathways;
--> statement-breakpoint
CREATE VIEW visible_pathways AS
SELECT p.* FROM pathways p
JOIN enabled_countries c ON c.code = p.country_code
WHERE p.published = 1 AND p.archived = 0
AND (p.imported = 0 OR EXISTS (
  SELECT 1 FROM current_visa_sources s WHERE s.pathway_id = p.id
));
--> statement-breakpoint
UPDATE directory_version SET token = lower(hex(randomblob(16)));
