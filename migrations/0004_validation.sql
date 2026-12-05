CREATE TABLE IF NOT EXISTS countries (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);
INSERT OR IGNORE INTO countries (code,name) SELECT country_code, min(country) FROM pathways GROUP BY country_code;
ALTER TABLE pathways ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1));
ALTER TABLE pathways ADD COLUMN ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0,1));
ALTER TABLE pathways ADD COLUMN ai_validated_at TEXT;
ALTER TABLE pathways ADD COLUMN ai_validated_revision INTEGER;
ALTER TABLE pathways ADD COLUMN ai_checked_at TEXT;
ALTER TABLE pathways ADD COLUMN ai_status TEXT;
UPDATE pathways SET ai_enabled = 1 WHERE published = 1;

CREATE TABLE IF NOT EXISTS validation_requests (
  id TEXT PRIMARY KEY,
  pathway_id TEXT NOT NULL REFERENCES pathways(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','resolved','dismissed')),
  staff_note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_validation ON validation_requests(pathway_id,user_id) WHERE state = 'open';

CREATE TABLE IF NOT EXISTS ai_validation_runs (
  id TEXT PRIMARY KEY,
  pathway_id TEXT NOT NULL REFERENCES pathways(id),
  revision INTEGER NOT NULL,
  campaign TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','verified','changes','inconclusive','failed','skipped')),
  detail TEXT,
  source TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT,
  UNIQUE (pathway_id,campaign)
);

CREATE TABLE IF NOT EXISTS staff_invites (
  digest TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  sent_by TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  redeemed_by TEXT REFERENCES users(id),
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
