CREATE INDEX orders_by_member ON billing_orders(user_id,mode,paid_until DESC,created DESC);
CREATE INDEX reviews_by_plan ON document_reviews(plan_id,created_at);
CREATE INDEX links_by_document ON document_links(document_id,plan_id);
CREATE INDEX documents_by_plan ON documents(plan_id);
CREATE INDEX cleanup_documents ON documents(created_at) WHERE status IN ('pending','deleting');
CREATE INDEX published_cards ON pathways(country,title) WHERE published=1 AND archived=0;

CREATE TABLE directory_version (id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL);
INSERT INTO directory_version VALUES (1,lower(hex(randomblob(16))));
CREATE TRIGGER directory_insert AFTER INSERT ON pathways WHEN NEW.published=1 AND NEW.archived=0
BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER directory_delete AFTER DELETE ON pathways WHEN OLD.published=1 AND OLD.archived=0
BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))) WHERE id=1; END;
CREATE TRIGGER directory_edit AFTER UPDATE OF id,title,country,country_code,category,summary,image_id,published,archived ON pathways
WHEN (OLD.published=1 AND OLD.archived=0) OR (NEW.published=1 AND NEW.archived=0)
BEGIN UPDATE directory_version SET token=lower(hex(randomblob(16))) WHERE id=1; END;

ALTER TABLE users ADD COLUMN review_version TEXT;
CREATE TRIGGER review_insert AFTER INSERT ON validation_requests
BEGIN UPDATE users SET review_version=lower(hex(randomblob(16))) WHERE id=NEW.user_id; END;
CREATE TRIGGER review_delete AFTER DELETE ON validation_requests
BEGIN UPDATE users SET review_version=lower(hex(randomblob(16))) WHERE id=OLD.user_id; END;
CREATE TRIGGER review_edit AFTER UPDATE ON validation_requests
BEGIN UPDATE users SET review_version=lower(hex(randomblob(16))) WHERE id IN (OLD.user_id,NEW.user_id); END;
CREATE INDEX reviews_by_pathway_owner ON validation_requests(pathway_id,user_id);
CREATE TRIGGER review_title AFTER UPDATE OF title ON pathways WHEN OLD.title<>NEW.title
BEGIN UPDATE users SET review_version=lower(hex(randomblob(16))) WHERE id IN (SELECT user_id FROM validation_requests WHERE pathway_id=NEW.id); END;
CREATE INDEX legacy_pathway_images ON pathway_images(id) WHERE length(content)>0;
