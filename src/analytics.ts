import type {Env} from './env.ts';

type Milestone = 'Account Created' | 'Application Started' | 'First Preparation Step Completed' | 'Paid Subscription Started';

// Run directly after the successful business write in the same D1 transaction.
export function milestone(env:Env,event:Milestone,id:string,user:string,properties:Record<string,string> = {}) {
  return env.DB.prepare(`INSERT OR IGNORE INTO analytics_milestones(event,milestone_id,user_id,properties,occurred,delivered)
    SELECT ?,?,?,?,?,? WHERE changes()>0`).bind(event,id,user,JSON.stringify(properties),Date.now(),env.MIXPANEL_PROJECT_TOKEN ? 0 : 1);
}

export async function deliverMilestones(env:Pick<Env,'DB'|'MIXPANEL_PROJECT_TOKEN'>) {
  if (!env.MIXPANEL_PROJECT_TOKEN) return;
  const {results} = await env.DB.prepare(`SELECT rowid,event,user_id,properties,occurred FROM analytics_milestones
    WHERE delivered=0 ORDER BY occurred,rowid LIMIT 500`).all<{rowid:number;event:string;user_id:string;properties:string;occurred:number}>();
  if (!results.length) return;
  const payload = results.map(row=>({event:row.event,properties:{
    ...JSON.parse(row.properties),token:env.MIXPANEL_PROJECT_TOKEN,$user_id:row.user_id,distinct_id:row.user_id,
    time:row.occurred,$insert_id:'vc-milestone-'+row.rowid
  }}));
  const response = await fetch('https://api-eu.mixpanel.com/track?ip=0&verbose=1',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  if (!response.ok || (await response.json<{status:number}>()).status!==1) throw new Error('Mixpanel milestone delivery failed');
  await env.DB.prepare('UPDATE analytics_milestones SET delivered=1 WHERE rowid IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(results.map(row=>row.rowid))).run();
}
