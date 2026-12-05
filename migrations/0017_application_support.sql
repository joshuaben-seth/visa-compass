CREATE TABLE review_settings (
  id INTEGER PRIMARY KEY CHECK(id=1), allowance INTEGER NOT NULL, fee TEXT, currency TEXT NOT NULL
);
INSERT INTO review_settings VALUES (1,1,NULL,'USD');
CREATE TABLE document_reviews (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id), files TEXT NOT NULL, feedback TEXT NOT NULL DEFAULT '{}',
  free INTEGER NOT NULL, fee TEXT NOT NULL, currency TEXT NOT NULL, state TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX one_pending_document_review ON document_reviews(plan_id) WHERE state!='complete';
CREATE TABLE review_usage (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL, free INTEGER NOT NULL
);
CREATE INDEX monthly_review_usage ON review_usage(user_id,month,free);
CREATE TABLE processing_enquiries (
  plan_id TEXT PRIMARY KEY REFERENCES plans(id) ON DELETE CASCADE,
  message TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
