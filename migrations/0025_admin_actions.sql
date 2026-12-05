CREATE TABLE admin_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  module TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  status INTEGER
);
CREATE INDEX admin_actions_module ON admin_actions(module,id DESC);
CREATE INDEX admin_actions_actor ON admin_actions(actor_id,id DESC);
CREATE INDEX admin_actions_actor_module ON admin_actions(actor_id,module,id DESC);
