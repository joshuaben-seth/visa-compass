CREATE TABLE analytics_milestones (
  event TEXT NOT NULL, milestone_id TEXT NOT NULL, user_id TEXT NOT NULL,
  properties TEXT NOT NULL DEFAULT '{}', occurred INTEGER NOT NULL DEFAULT (unixepoch()),
  delivered INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(event,milestone_id)
);
CREATE INDEX analytics_pending ON analytics_milestones(occurred) WHERE delivered=0;
INSERT INTO analytics_milestones(event,milestone_id,user_id,delivered)
SELECT 'First Preparation Step Completed',p.id,p.user_id,1 FROM plans p
WHERE EXISTS (SELECT 1 FROM plan_checks WHERE plan_id=p.id)
   OR EXISTS (SELECT 1 FROM document_links WHERE plan_id=p.id);
INSERT INTO analytics_milestones(event,milestone_id,user_id,delivered)
SELECT DISTINCT 'Paid Subscription Started',mode || ':' || user_id,user_id,1 FROM billing_orders WHERE paid_until>0;
