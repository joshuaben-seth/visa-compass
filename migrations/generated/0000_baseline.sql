CREATE TABLE `auth_challenges` (
	`digest` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `challenges_expiration` ON `auth_challenges` (`expires_at`);--> statement-breakpoint
CREATE TABLE `member_avatars` (
	`user_id` text PRIMARY KEY NOT NULL,
	`object_key` text NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "member_avatars_check_1" CHECK(source IN ('upload','google'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_avatars_object_key_unique` ON `member_avatars` (`object_key`);--> statement-breakpoint
CREATE TABLE `member_passports` (
	`user_id` text NOT NULL,
	`country_code` text NOT NULL,
	`document_id` text,
	PRIMARY KEY(`user_id`, `country_code`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passport_document` ON `member_passports` (`document_id`) WHERE document_id IS NOT NULL;--> statement-breakpoint
CREATE TABLE `member_pathway_history` (
	`user_id` text NOT NULL,
	`pathway_id` text NOT NULL,
	`last_viewed` integer NOT NULL,
	PRIMARY KEY(`user_id`, `pathway_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `recent_member_pathways` ON `member_pathway_history` (`user_id`,last_viewed DESC);--> statement-breakpoint
CREATE TABLE `passkey_accounts` (
	`handle` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`public_key` text NOT NULL,
	`counter` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passkey_accounts_credential_id_unique` ON `passkey_accounts` (`credential_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `passkey_accounts_user_id_unique` ON `passkey_accounts` (`user_id`);--> statement-breakpoint
CREATE TABLE `pending_avatar_objects` (
	`object_key` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `pending_avatars_by_time` ON `pending_avatar_objects` (`created_at`);--> statement-breakpoint
CREATE TABLE `policy_acceptances` (
	`subject` text NOT NULL,
	`policy` text NOT NULL,
	`version` text NOT NULL,
	`accepted_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	PRIMARY KEY(`subject`, `policy`, `version`)
);
--> statement-breakpoint
CREATE TABLE `profile_photos` (
	`user_id` text PRIMARY KEY NOT NULL,
	`jpeg` blob NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`digest` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`verified_email` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_expiration` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`google_sub` text,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT ('member') NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`free_application` text,
	`research_model` text,
	`review_version` text,
	`chosen_name` integer DEFAULT (0) NOT NULL,
	`google_photo` text,
	CONSTRAINT "users_check_1" CHECK(role IN ('member','admin'))
);
--> statement-breakpoint
CREATE INDEX `users_by_registration` ON `users` (created_at DESC,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `verified_email` ON `users` (lower(email)) WHERE email <> '';--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_sub_unique` ON `users` (`google_sub`);--> statement-breakpoint
CREATE TABLE `countries` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT (1) NOT NULL,
	CONSTRAINT "countries_check_1" CHECK(active IN (0,1))
);
--> statement-breakpoint
CREATE TABLE `directory_version` (
	`id` integer PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	CONSTRAINT "directory_version_check_1" CHECK(id=1)
);
--> statement-breakpoint
CREATE TABLE `pathway_images` (
	`id` text PRIMARY KEY NOT NULL,
	`content` blob NOT NULL
);
--> statement-breakpoint
CREATE INDEX `legacy_pathway_images` ON `pathway_images` (`id`) WHERE length(content)>0;--> statement-breakpoint
CREATE TABLE `pathway_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`pathway_id` text NOT NULL,
	`revision` integer NOT NULL,
	`note` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pathway_updates_pathway_id_revision_unique` ON `pathway_updates` (`pathway_id`,`revision`);--> statement-breakpoint
CREATE TABLE `pathway_views` (
	`viewer` text NOT NULL,
	`pathway_id` text NOT NULL,
	`opened` integer NOT NULL,
	PRIMARY KEY(`viewer`, `pathway_id`)
);
--> statement-breakpoint
CREATE INDEX `views_by_time` ON `pathway_views` (`viewer`,`opened`);--> statement-breakpoint
CREATE TABLE `pathways` (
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
	CONSTRAINT "pathways_check_1" CHECK(category IN ('Study','Work','Visit','Residency','Citizenship')),
	CONSTRAINT "pathways_check_2" CHECK(published IN (0,1)),
	CONSTRAINT "pathways_check_3" CHECK(archived IN (0,1)),
	CONSTRAINT "pathways_check_4" CHECK(ai_enabled IN (0,1))
);
--> statement-breakpoint
CREATE INDEX `published_cards` ON `pathways` (`country`,`title`) WHERE published=1 AND archived=0;--> statement-breakpoint
CREATE TABLE `deleted_document_objects` (
	`object_key` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `document_links` (
	`plan_id` text NOT NULL,
	`item_id` text NOT NULL,
	`document_id` text NOT NULL,
	PRIMARY KEY(`plan_id`, `item_id`, `document_id`),
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `links_by_document` ON `document_links` (`document_id`,`plan_id`);--> statement-breakpoint
CREATE TABLE `document_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`user_id` text NOT NULL,
	`files` text NOT NULL,
	`feedback` text DEFAULT ('{}') NOT NULL,
	`free` integer NOT NULL,
	`fee` text NOT NULL,
	`currency` text NOT NULL,
	`state` text NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_pending_document_review` ON `document_reviews` (`plan_id`) WHERE state='queued';--> statement-breakpoint
CREATE INDEX `reviews_by_plan` ON `document_reviews` (`plan_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`tag` text,
	`plan_id` text,
	`item_id` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`status` text DEFAULT ('pending') NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "documents_check_1" CHECK(status IN ('pending','ready','deleting'))
);
--> statement-breakpoint
CREATE INDEX `cleanup_documents` ON `documents` (`created_at`) WHERE status IN ('pending','deleting');--> statement-breakpoint
CREATE INDEX `documents_by_plan` ON `documents` (`plan_id`);--> statement-breakpoint
CREATE INDEX `documents_by_user_tag` ON `documents` (`user_id`,`tag`,`status`);--> statement-breakpoint
CREATE TABLE `plan_checks` (
	`plan_id` text NOT NULL,
	`item_id` text NOT NULL,
	PRIMARY KEY(`plan_id`, `item_id`),
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `plans` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`pathway_id` text NOT NULL,
	`snapshot` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`note` text DEFAULT ('') NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plans_user_id_pathway_id_unique` ON `plans` (`user_id`,`pathway_id`);--> statement-breakpoint
CREATE TABLE `processing_enquiries` (
	`plan_id` text PRIMARY KEY NOT NULL,
	`message` text NOT NULL,
	`reply` text DEFAULT ('') NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `read_updates` (
	`user_id` text NOT NULL,
	`update_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `update_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`update_id`) REFERENCES `pathway_updates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `review_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`allowance` integer NOT NULL,
	`fee` text,
	`currency` text NOT NULL,
	CONSTRAINT "review_settings_check_1" CHECK(id=1)
);
--> statement-breakpoint
CREATE TABLE `review_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`month` text NOT NULL,
	`free` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `monthly_review_usage` ON `review_usage` (`user_id`,`month`,`free`);--> statement-breakpoint
CREATE TABLE `step_notes` (
	`plan_id` text NOT NULL,
	`item_id` text NOT NULL,
	`note` text NOT NULL,
	PRIMARY KEY(`plan_id`, `item_id`),
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `admin_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`actor_id` text NOT NULL,
	`actor_email` text NOT NULL,
	`module` text NOT NULL,
	`action` text NOT NULL,
	`target` text NOT NULL,
	`status` integer
);
--> statement-breakpoint
CREATE INDEX `admin_actions_actor_module` ON `admin_actions` (`actor_id`,`module`,id DESC);--> statement-breakpoint
CREATE INDEX `admin_actions_actor` ON `admin_actions` (`actor_id`,id DESC);--> statement-breakpoint
CREATE INDEX `admin_actions_module` ON `admin_actions` (`module`,id DESC);--> statement-breakpoint
CREATE TABLE `backoffice_admins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text COLLATE NOCASE NOT NULL,
	`owner` integer DEFAULT (0) NOT NULL,
	`pages` text DEFAULT ('[]') NOT NULL,
	CONSTRAINT "backoffice_admins_check_1" CHECK(owner IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sole_backoffice_owner` ON `backoffice_admins` (`owner`) WHERE owner=1;--> statement-breakpoint
CREATE UNIQUE INDEX `backoffice_admins_email_unique` ON `backoffice_admins` (`email`);--> statement-breakpoint
CREATE TABLE `staff_invites` (
	`digest` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`sent_by` text NOT NULL,
	`expires_at` integer NOT NULL,
	`redeemed_by` text,
	`revoked` integer DEFAULT (0) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`owner_issued` integer DEFAULT (0) NOT NULL,
	`pages` text DEFAULT ('[]') NOT NULL,
	FOREIGN KEY (`sent_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`redeemed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "staff_invites_check_1" CHECK(revoked IN (0,1))
);
--> statement-breakpoint
CREATE TABLE `validation_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`pathway_id` text NOT NULL,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`state` text DEFAULT ('open') NOT NULL,
	`staff_note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`closed_at` text,
	`reviewing` integer DEFAULT (0) NOT NULL,
	`reply` text DEFAULT ('') NOT NULL,
	`seen` integer DEFAULT (0) NOT NULL,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "validation_requests_check_1" CHECK(state IN ('open','resolved','dismissed'))
);
--> statement-breakpoint
CREATE INDEX `reviews_by_pathway_owner` ON `validation_requests` (`pathway_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `validation_request_owner` ON `validation_requests` (`user_id`,created_at DESC);--> statement-breakpoint
CREATE UNIQUE INDEX `one_open_validation` ON `validation_requests` (`pathway_id`,`user_id`) WHERE state = 'open';--> statement-breakpoint
CREATE TABLE `billing_events` (
	`mode` text NOT NULL,
	`id` text NOT NULL,
	`payload` text NOT NULL,
	`attempts` integer DEFAULT (0) NOT NULL,
	`retry_at` integer DEFAULT (0) NOT NULL,
	`done` integer DEFAULT (0) NOT NULL,
	PRIMARY KEY(`mode`, `id`)
);
--> statement-breakpoint
CREATE INDEX `events_due` ON `billing_events` (`mode`,`done`,`retry_at`);--> statement-breakpoint
CREATE TABLE `billing_markets` (
	`country` text PRIMARY KEY NOT NULL,
	`price_id` text NOT NULL,
	FOREIGN KEY (`price_id`) REFERENCES `billing_prices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `billing_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`user_id` text NOT NULL,
	`price_id` text NOT NULL,
	`intent` text NOT NULL,
	`state` text DEFAULT ('pending') NOT NULL,
	`checkout_id` text,
	`checkout_url` text,
	`customer_id` text,
	`subscription_id` text,
	`status` text,
	`paid_until` integer DEFAULT (0) NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`price_id`) REFERENCES `billing_prices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `orders_by_member` ON `billing_orders` (`user_id`,`mode`,paid_until DESC,created DESC);--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_identity` ON `billing_orders` (`mode`,`subscription_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `checkout_identity` ON `billing_orders` (`mode`,`checkout_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pending_checkout` ON `billing_orders` (`mode`,`user_id`) WHERE state='pending';--> statement-breakpoint
CREATE TABLE `billing_prices` (
	`id` text PRIMARY KEY NOT NULL,
	`currency` text NOT NULL,
	`amount` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `billing_products` (
	`mode` text NOT NULL,
	`price_id` text NOT NULL,
	`product_id` text NOT NULL,
	PRIMARY KEY(`mode`, `price_id`),
	FOREIGN KEY (`price_id`) REFERENCES `billing_prices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `analytics_milestones` (
	`event` text NOT NULL,
	`milestone_id` text NOT NULL,
	`user_id` text NOT NULL,
	`properties` text DEFAULT ('{}') NOT NULL,
	`occurred` integer DEFAULT (unixepoch()) NOT NULL,
	`delivered` integer DEFAULT (0) NOT NULL,
	PRIMARY KEY(`event`, `milestone_id`)
);
--> statement-breakpoint
CREATE INDEX `analytics_pending` ON `analytics_milestones` (`occurred`) WHERE delivered=0;--> statement-breakpoint
CREATE TABLE `welcome_responses` (
	`browser_key` text PRIMARY KEY NOT NULL,
	`purpose` text,
	`countries` text NOT NULL,
	`timing` text,
	`budget` text
);
--> statement-breakpoint
CREATE TABLE `ai_validation_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`pathway_id` text NOT NULL,
	`revision` integer NOT NULL,
	`campaign` text NOT NULL,
	`status` text NOT NULL,
	`detail` text,
	`source` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ai_validation_runs_check_1" CHECK(status IN ('queued','verified','changes','inconclusive','failed','skipped'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_validation_runs_pathway_id_campaign_unique` ON `ai_validation_runs` (`pathway_id`,`campaign`);--> statement-breakpoint
CREATE TABLE `eligibility_profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`answers` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `filing_events` (
	`id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `filing_reservations` (
	`order_id` text PRIMARY KEY NOT NULL,
	`currency` text NOT NULL,
	`reserved` text NOT NULL,
	`wallet_hold` text,
	`wallet_currency` text,
	`wallet_state` text,
	`settled` text,
	`state` text DEFAULT ('reserved') NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `service_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `service_defaults` (
	`service` text PRIMARY KEY NOT NULL,
	`mode` text DEFAULT ('percent') NOT NULL,
	`markup` text DEFAULT ('0') NOT NULL,
	`currency` text DEFAULT ('USD') NOT NULL
);
--> statement-breakpoint
CREATE TABLE `service_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`user_id` text NOT NULL,
	`mode` text NOT NULL,
	`service` text NOT NULL,
	`offer_id` text,
	`quote` text NOT NULL,
	`selection` text NOT NULL,
	`expires` integer NOT NULL,
	`created` integer NOT NULL,
	`state` text DEFAULT ('quoted') NOT NULL,
	`checkout_id` text,
	`checkout_url` text,
	`charge_id` text,
	`remote_id` text,
	`action_url` text,
	`result` text,
	`lease_until` integer DEFAULT (0) NOT NULL,
	`next_check` integer DEFAULT (0) NOT NULL,
	`reason` text,
	`invalidated` integer,
	`intake_started` integer,
	`adjustment` text,
	`submitted_at` integer,
	`attempts` integer DEFAULT (0) NOT NULL,
	`pdf_removed` integer DEFAULT (0) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_completed_filing` ON `service_orders` (`mode`,`plan_id`) WHERE service='filing' AND state='complete';--> statement-breakpoint
CREATE UNIQUE INDEX `one_open_service` ON `service_orders` (`mode`,`plan_id`,`service`) WHERE state IN ('quoted','checkout','paid','working','staff_queue','applicant','awaiting_funds','reconciling','attention','fee_due','extra_fee');--> statement-breakpoint
CREATE INDEX `service_history` ON `service_orders` (`user_id`,`plan_id`,`created`);--> statement-breakpoint
CREATE INDEX `service_work` ON `service_orders` (`mode`,`state`,`next_check`);--> statement-breakpoint
CREATE UNIQUE INDEX `service_checkout` ON `service_orders` (`mode`,`checkout_id`);--> statement-breakpoint
CREATE TABLE `service_refunds` (
	`mode` text NOT NULL,
	`charge_id` text NOT NULL,
	`order_id` text NOT NULL,
	`state` text DEFAULT ('pending') NOT NULL,
	`remote_id` text,
	`reference` text,
	`amount` text,
	`next_attempt` integer DEFAULT (0) NOT NULL,
	`attempts` integer DEFAULT (0) NOT NULL,
	PRIMARY KEY(`mode`, `charge_id`),
	FOREIGN KEY (`order_id`) REFERENCES `service_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `visa_aliases` (
	`provider` text NOT NULL,
	`external_id` text NOT NULL,
	`pathway_id` text NOT NULL,
	PRIMARY KEY(`provider`, `external_id`),
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `visa_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`pathway_id` text NOT NULL,
	`service` text NOT NULL,
	`route` text NOT NULL,
	`enabled` integer NOT NULL,
	`currency` text NOT NULL,
	`supplier` text NOT NULL,
	`government` text NOT NULL,
	`cost_reference` text DEFAULT ('') NOT NULL,
	`verified_at` text,
	`expires` text NOT NULL,
	`markup_mode` text,
	`markup` text,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`service`) REFERENCES `service_defaults`(`service`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `visa_offers_pathway_id_service_unique` ON `visa_offers` (`pathway_id`,`service`);--> statement-breakpoint
CREATE TABLE `visa_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT (0) NOT NULL,
	`ttl_days` integer DEFAULT (2) NOT NULL,
	`active_run` text,
	`checked_at` text,
	`last_error` text,
	`run_id` text,
	`cursor` text,
	`lease_until` integer DEFAULT (0)
);
--> statement-breakpoint
CREATE TABLE `visa_sources` (
	`provider` text NOT NULL,
	`run` text NOT NULL,
	`external_id` text NOT NULL,
	`pathway_id` text NOT NULL,
	`payload` text NOT NULL,
	`expires` text NOT NULL,
	`needs_mapping` integer DEFAULT (0) NOT NULL,
	PRIMARY KEY(`provider`, `run`, `external_id`),
	FOREIGN KEY (`provider`) REFERENCES `visa_providers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pathway_id`) REFERENCES `pathways`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `visa_sources_route` ON `visa_sources` (`pathway_id`,`provider`,`run`,`expires`);