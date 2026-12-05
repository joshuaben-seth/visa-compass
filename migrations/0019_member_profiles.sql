CREATE TABLE member_passports (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL,
  PRIMARY KEY (user_id,country_code)
);
CREATE TABLE member_pathway_history (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pathway_id TEXT NOT NULL REFERENCES pathways(id) ON DELETE CASCADE,
  last_viewed INTEGER NOT NULL,
  PRIMARY KEY (user_id,pathway_id)
);
CREATE INDEX recent_member_pathways ON member_pathway_history(user_id,last_viewed DESC);
INSERT INTO member_pathway_history
SELECT u.id,p.id,v.opened FROM pathway_views v
JOIN users u ON v.viewer='member:' || u.id JOIN pathways p ON p.id=v.pathway_id;
ALTER TABLE pathways ADD COLUMN passport_countries TEXT NOT NULL DEFAULT '[]';
