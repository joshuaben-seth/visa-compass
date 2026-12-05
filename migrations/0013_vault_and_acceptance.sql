ALTER TABLE documents RENAME TO original_documents;
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag TEXT,
  plan_id TEXT REFERENCES plans(id) ON DELETE SET NULL,
  item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','deleting')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO documents(id,user_id,plan_id,item_id,name,mime,size,status,created_at)
SELECT id,user_id,plan_id,item_id,name,mime,size,status,created_at FROM original_documents;
UPDATE documents SET tag='passport' WHERE item_id='passport' AND plan_id IN
  (SELECT id FROM plans WHERE pathway_id IN ('canada-study','uk-skilled-worker','germany-opportunity','australia-student','uk-visitor'));
DROP TABLE original_documents;
CREATE INDEX documents_by_user_tag ON documents(user_id,tag,status);
CREATE TABLE document_links (
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  PRIMARY KEY(plan_id,item_id,document_id)
);
INSERT INTO document_links SELECT plan_id,item_id,id FROM documents;
CREATE TABLE policy_acceptances (
  subject TEXT NOT NULL,
  policy TEXT NOT NULL,
  version TEXT NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(subject,policy,version)
);
CREATE TABLE step_notes (
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  note TEXT NOT NULL,
  PRIMARY KEY(plan_id,item_id)
);
