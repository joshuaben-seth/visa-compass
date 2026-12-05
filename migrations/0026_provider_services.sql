CREATE TABLE visa_providers (
 id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, ttl_days INTEGER NOT NULL DEFAULT 2,
 active_run TEXT, checked_at TEXT, last_error TEXT, run_id TEXT, cursor TEXT, lease_until INTEGER DEFAULT 0
);
INSERT INTO visa_providers(id) VALUES ('immigrationok'),('sherpa'),('opaige');
ALTER TABLE pathways ADD COLUMN imported INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pathways ADD COLUMN import_version TEXT;
ALTER TABLE pathways ADD COLUMN editor_override INTEGER NOT NULL DEFAULT 0;
CREATE TABLE visa_sources (
 provider TEXT NOT NULL REFERENCES visa_providers(id), run TEXT NOT NULL, external_id TEXT NOT NULL,
 pathway_id TEXT NOT NULL REFERENCES pathways(id), payload TEXT NOT NULL, expires TEXT NOT NULL, needs_mapping INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(provider,run,external_id)
);
CREATE INDEX visa_sources_route ON visa_sources(pathway_id,provider,run,expires);
CREATE TABLE visa_aliases (
 provider TEXT NOT NULL, external_id TEXT NOT NULL, pathway_id TEXT NOT NULL REFERENCES pathways(id),
 PRIMARY KEY(provider,external_id)
);
CREATE VIEW current_visa_sources AS SELECT s.*,p.enabled,p.checked_at FROM visa_sources s
 JOIN visa_providers p ON p.id=s.provider AND p.active_run=s.run WHERE s.needs_mapping=0 AND coalesce(json_extract(s.payload,'$.effective'),'')<=strftime('%Y-%m-%d','now') AND s.expires>strftime('%Y-%m-%dT%H:%M:%fZ','now');
CREATE VIEW visible_pathways AS SELECT p.* FROM pathways p WHERE p.published=1 AND p.archived=0
 AND (p.imported=0 OR EXISTS (SELECT 1 FROM current_visa_sources s WHERE s.pathway_id=p.id));
CREATE TABLE service_defaults (
 service TEXT PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'percent', markup TEXT NOT NULL DEFAULT '0'
);
INSERT INTO service_defaults(service) VALUES ('review'),('filing');
CREATE TABLE visa_offers (
 id TEXT PRIMARY KEY, pathway_id TEXT NOT NULL REFERENCES pathways(id), service TEXT NOT NULL REFERENCES service_defaults(service),
 route TEXT NOT NULL, enabled INTEGER NOT NULL, currency TEXT NOT NULL, supplier TEXT NOT NULL,
 government TEXT NOT NULL, cost_reference TEXT NOT NULL DEFAULT '', verified_at TEXT, expires TEXT NOT NULL, markup_mode TEXT, markup TEXT,
 UNIQUE(pathway_id,service)
);
CREATE TABLE service_orders (
 id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, user_id TEXT NOT NULL, mode TEXT NOT NULL, service TEXT NOT NULL,
 offer_id TEXT, quote TEXT NOT NULL, selection TEXT NOT NULL, expires INTEGER NOT NULL,
 created INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'quoted', checkout_id TEXT, checkout_url TEXT,
 charge_id TEXT, remote_id TEXT, action_url TEXT, result TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
 next_check INTEGER NOT NULL DEFAULT 0, reason TEXT, invalidated INTEGER, intake_started INTEGER, adjustment TEXT, submitted_at INTEGER
);
CREATE UNIQUE INDEX service_checkout ON service_orders(mode,checkout_id);
CREATE INDEX service_work ON service_orders(mode,state,next_check);
CREATE INDEX service_history ON service_orders(user_id,plan_id,created);
CREATE TABLE service_refunds (
 mode TEXT NOT NULL, charge_id TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES service_orders(id),
 state TEXT NOT NULL DEFAULT 'pending', remote_id TEXT, PRIMARY KEY(mode,charge_id)
);
CREATE TABLE filing_reservations (
 order_id TEXT PRIMARY KEY REFERENCES service_orders(id), currency TEXT NOT NULL,
 reserved TEXT NOT NULL, wallet_hold TEXT, wallet_currency TEXT, wallet_state TEXT, settled TEXT, state TEXT NOT NULL DEFAULT 'reserved'
);
UPDATE review_settings SET allowance=0;
UPDATE document_reviews SET state='legacy_payment' WHERE state='payment';
DROP INDEX one_pending_document_review;
CREATE UNIQUE INDEX one_pending_document_review ON document_reviews(plan_id) WHERE state='queued';
CREATE TABLE eligibility_profiles (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, answers TEXT NOT NULL
);

ALTER TABLE service_defaults ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';
CREATE UNIQUE INDEX one_open_service ON service_orders(mode,plan_id,service)
 WHERE state IN ('quoted','checkout','paid','working','staff_queue','applicant','awaiting_funds','reconciling','attention','fee_due','extra_fee');
CREATE TRIGGER offer_reprice AFTER UPDATE ON visa_offers
WHEN OLD.supplier!=NEW.supplier OR OLD.currency!=NEW.currency OR OLD.government!=NEW.government OR OLD.enabled!=NEW.enabled OR OLD.route!=NEW.route OR OLD.markup IS NOT NEW.markup OR OLD.markup_mode IS NOT NEW.markup_mode OR NEW.expires<OLD.expires
BEGIN UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),state='stale' WHERE offer_id=OLD.id AND state IN ('quoted','checkout'); END;
CREATE TRIGGER default_reprice AFTER UPDATE ON service_defaults
WHEN OLD.mode!=NEW.mode OR OLD.markup!=NEW.markup OR OLD.currency!=NEW.currency
BEGIN UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),state='stale'
 WHERE offer_id IN (SELECT id FROM visa_offers WHERE service=NEW.service AND markup IS NULL) AND state IN ('quoted','checkout'); END;
CREATE TRIGGER staff_reprice AFTER UPDATE ON review_settings WHEN OLD.fee IS NOT NEW.fee OR OLD.currency!=NEW.currency
BEGIN UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),state='stale' WHERE service='staff' AND state IN ('quoted','checkout'); END;
CREATE TRIGGER disable_sales AFTER UPDATE OF enabled ON visa_providers WHEN OLD.enabled=1 AND NEW.enabled=0 AND NEW.id='opaige'
BEGIN UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),state='stale' WHERE service!='staff' AND state IN ('quoted','checkout'); END;
ALTER TABLE service_refunds ADD COLUMN reference TEXT;
ALTER TABLE service_refunds ADD COLUMN amount TEXT;
ALTER TABLE service_refunds ADD COLUMN next_attempt INTEGER NOT NULL DEFAULT 0;
ALTER TABLE service_refunds ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE service_orders ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE service_orders ADD COLUMN pdf_removed INTEGER NOT NULL DEFAULT 0;
CREATE TABLE filing_events(id TEXT PRIMARY KEY);
CREATE TRIGGER service_plan_cleanup BEFORE DELETE ON plans BEGIN
 SELECT RAISE(ABORT,'Paid service in progress') WHERE EXISTS (SELECT 1 FROM service_orders WHERE plan_id=OLD.id AND state IN ('paid','staff_queue','applicant','awaiting_funds','fee_due','extra_fee','attention','reconciling'));  INSERT OR IGNORE INTO deleted_document_objects SELECT 'review-orders/' || id FROM service_orders WHERE plan_id=OLD.id AND service='review';  UPDATE service_orders SET selection='{}',result=NULL,action_url=NULL,state=CASE WHEN state IN ('quoted','checkout') THEN 'stale' ELSE state END,
 invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)) WHERE plan_id=OLD.id; END;

CREATE TRIGGER catalogue_sales AFTER UPDATE OF active_run,enabled ON visa_providers WHEN NEW.id IN ('sherpa','immigrationok') BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))); UPDATE service_orders SET invalidated=coalesce(invalidated,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),state='stale' WHERE service!='staff' AND state IN ('quoted','checkout') AND offer_id IN (SELECT o.id FROM visa_offers o JOIN pathways p ON p.id=o.pathway_id WHERE p.imported=1 AND NOT EXISTS (SELECT 1 FROM current_visa_sources s WHERE s.pathway_id=p.id AND s.enabled=1)); END;

CREATE UNIQUE INDEX one_completed_filing ON service_orders(mode,plan_id) WHERE service='filing' AND state='complete';
