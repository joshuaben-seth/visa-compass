ALTER TABLE validation_requests ADD COLUMN reviewing INTEGER NOT NULL DEFAULT 0;
ALTER TABLE validation_requests ADD COLUMN reply TEXT NOT NULL DEFAULT '';
ALTER TABLE validation_requests ADD COLUMN seen INTEGER NOT NULL DEFAULT 0;
CREATE INDEX validation_request_owner ON validation_requests(user_id,created_at DESC);
