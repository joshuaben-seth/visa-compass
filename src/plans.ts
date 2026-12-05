import {enrichPathway} from './visa-catalogue.ts';
import {conditionalRules} from './visa-conditions.ts';
import {passportCountries} from './passport-countries.ts';
import {milestone} from './analytics.ts';
import type { Env } from './env.ts';
import type { Member } from './types.ts';
import {supportQueries,supportData} from './support-data.ts';
import { checklistTag } from './document-tags.ts';
import { first, HttpError, json, rows, write } from './http.ts';
import { billingMode, editableCondition, openPathway, requireEditable, subscribed } from './access.ts';

export async function ownerPlan(env: Env, user: Member, id: string) {
  const row = await first(env.DB, 'SELECT * FROM plans WHERE id = ? AND user_id = ?', id, user.id);
  if (!row) throw new HttpError(404, 'Plan not found.');
  return { id: row.id, note:row.note, pathwayId: row.pathway_id, pathway: JSON.parse(row.snapshot), createdAt: row.created_at };
}

function documentQueries(db: D1Database,planId: string,userId: string) {
  return [
    db.prepare(`SELECT d.id,l.item_id,d.name,d.size,d.mime,d.tag,d.created_at
      FROM document_links l JOIN documents d ON d.id=l.document_id
      WHERE l.plan_id=? AND d.user_id=? AND d.status='ready' ORDER BY d.created_at DESC`).bind(planId,userId),
    db.prepare(`SELECT id,name,size,mime,tag,created_at,
      (SELECT country_code FROM member_passports WHERE document_id=documents.id) AS passport_country FROM documents
      WHERE user_id=? AND tag IS NOT NULL AND status='ready' ORDER BY created_at DESC,id DESC`).bind(userId)
  ];
}

export async function planDocuments(env: Env,plan,user: Member) {
  const [linked,saved] = await env.DB.batch(documentQueries(env.DB,plan.id,user.id));
  return matchDocuments(plan.pathway,linked.results,saved.results);
}

function matchDocuments(pathway,linked,saved) {
  for (const item of pathway.requirements) {
    const tag = checklistTag(item);
    const match = saved.find(doc => doc.tag === tag && (tag !== 'passport' || !pathway.application_passport || doc.passport_country === pathway.application_passport));
    if (match && !linked.some(doc => doc.item_id === item.id)) linked.push({...match,item_id:item.id,automatic:true});
  }
  return linked;
}

async function applicationPathway(env,user,pathway, passport: unknown) {
  const profile=await first(env.DB,'SELECT answers FROM eligibility_profiles WHERE user_id=?',user.id);
  const answers=JSON.parse(profile?.answers || '{}');
  if(pathway.imported) pathway=await enrichPathway(env,pathway,{passport,residence:answers.residence});
  pathway={...pathway,eligibilityConditions:conditionalRules(pathway.rules,answers)};
  pathway={...pathway,requirements:pathway.requirements.filter(item=>!conditionalRules(item.conditions,answers).some(c=>c.state==='unmet'))};
  const eligible = pathway.passport_countries || [];
  if (!passport && !eligible.length && !pathway.requirements.some(step => step.passport_countries?.length)) return pathway;
  if (!passportCountries([passport]) || (eligible.length && !eligible.includes(passport))) {
    throw Object.assign(new HttpError(400,'Choose the passport you will use for this application.'), {details:{passportChoices:eligible}});
  }
  return {...pathway,application_passport:passport,requirements:pathway.requirements.filter(step =>
    !step.passport_countries?.length || step.passport_countries.includes(passport))};
}

export async function createPlan(env: Env, user: Member, pathwayId: string, passport?: unknown) {
  const previous = await first(env.DB, 'SELECT id FROM plans WHERE user_id = ? AND pathway_id = ?', user.id, pathwayId);
  if (previous) return json(previous);
  const paid = await subscribed(env, user);
  const limitError = () => Object.assign(new HttpError(402, 'Subscribe to prepare more than one application.'), {details:{gate:'subscription'}});
  if (!paid && await first(env.DB, 'SELECT 1 FROM plans WHERE user_id=?', user.id)) throw limitError();
  const {pathway} = await openPathway(env,user,pathwayId);
  if (pathway.informationOnly) throw new HttpError(409,'This pathway is currently available for information only.');
  const id = crypto.randomUUID();
  const [insertion] = await env.DB.batch([env.DB.prepare(`INSERT INTO plans (id,user_id,pathway_id,snapshot) SELECT ?,?,?,?
    WHERE NOT EXISTS (SELECT 1 FROM plans WHERE user_id=?) OR EXISTS
    (SELECT 1 FROM billing_orders WHERE user_id=? AND mode=? AND paid_until>?)
    ON CONFLICT(user_id,pathway_id) DO NOTHING RETURNING id`).bind(
    id,user.id,pathwayId,JSON.stringify(await applicationPathway(env,user,pathway,passport)),user.id,user.id,billingMode(env),Date.now()),
    milestone(env,'Application Started',id,user.id,{pathway_id:pathwayId})
  ]);
  const created = insertion.results[0];
  if (!created) {
    const existing = await first(env.DB,'SELECT id FROM plans WHERE user_id=? AND pathway_id=?',user.id,pathwayId);
    if (existing) return json(existing);
    throw limitError();
  }
  return json(created, 201);
}

export async function listPlans(env: Env, user: Member) {
  const plans = await rows(env.DB, `SELECT p.id, p.created_at, p.snapshot, current.revision AS latest,
    (current.id IN (SELECT id FROM visible_pathways)) AS published, (SELECT count(*) FROM plan_checks c WHERE c.plan_id = p.id) AS complete
    FROM plans p JOIN pathways current ON current.id = p.pathway_id
    WHERE p.user_id = ? ORDER BY p.created_at DESC`, user.id);
  return json(plans.map(plan => {
    const {country,country_code,title,category,requirements,revision} = JSON.parse(plan.snapshot);
    return {...plan,snapshot:{country,country_code,title,category,revision}, total:requirements.length};
  }));
}

export async function planDetails(env: Env,user: Member,id: string,includeSupport: boolean) {
  const db = env.DB;
  const plan = await first(db,`SELECT p.snapshot,p.note,latest.revision,
    (latest.id IN (SELECT id FROM visible_pathways)) AS published,(${editableCondition}) AS editable
    FROM plans p JOIN users ON users.id=p.user_id JOIN pathways latest ON latest.id=p.pathway_id
    WHERE p.user_id=?1 AND p.id=?2`,user.id,id,billingMode(env),Date.now());
  if (!plan) throw new HttpError(404,'Plan not found.');
  const [checks,linked,saved,notes,...support] = await db.batch([
    db.prepare('SELECT item_id FROM plan_checks WHERE plan_id=?').bind(id),
    ...documentQueries(db,id,user.id),
    db.prepare('SELECT item_id,note FROM step_notes WHERE plan_id=?').bind(id),
    ...(includeSupport ? supportQueries(db,user.id,id) : [])
  ]);
  const pathway = JSON.parse(plan.snapshot);
  const {id:pathwayId,title,country,country_code,category,requirements,source,revision} = pathway;
  return json({
    id,note:plan.note,editable:Boolean(plan.editable),canChoose:!user.free_application,
    pathway:{id:pathwayId,title,country,country_code,category,application_passport:pathway.application_passport,requirements:requirements.map(item=>({...item,documentTag:checklistTag(item)})),source,revision},
    completed:(checks.results as {item_id:string}[]).map(row=>row.item_id),documents:matchDocuments(pathway,linked.results,saved.results),
    notes:Object.fromEntries((notes.results as {item_id:string;note:string}[]).map(row=>[row.item_id,row.note])),
    latest:{revision:plan.revision,published:plan.published},
    ...(includeSupport && {support:supportData(support)})
  });
}

export async function refreshPlan(env: Env, user: Member, id: string, passport?: unknown) {
  const plan = await ownerPlan(env, user, id);
  await requireEditable(env,user,id);
  const {pathway:latest} = await openPathway(env,user,plan.pathwayId);
  if (latest.revision <= plan.pathway.revision) return json({ success: true });
  const updated = await applicationPathway(env,user,latest,passport ?? plan.pathway.application_passport);
  const before = new Map(plan.pathway.requirements.map(({ id, label, detail, document }) => [id, JSON.stringify([label, detail, document])]));
  const keep = updated.requirements.filter(({ id, label, detail, document }) => before.get(id) === JSON.stringify([label, detail, document])).map(item => item.id);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM plan_checks WHERE plan_id = ? AND item_id NOT IN (SELECT value FROM json_each(?))
      AND EXISTS (SELECT 1 FROM plans WHERE id = ? AND json_extract(snapshot,'$.revision') = ?)`)
      .bind(plan.id, JSON.stringify(keep), plan.id, plan.pathway.revision),
    env.DB.prepare(`UPDATE plans SET snapshot = ? WHERE id = ? AND json_extract(snapshot,'$.revision') = ?`)
      .bind(JSON.stringify(updated), plan.id, plan.pathway.revision)
  ]);
  return json({ success: true });
}

export async function setCheck(env: Env, user: Member, planId: string, itemId: string, complete: boolean) {
  const plan = await ownerPlan(env, user, planId);
  await requireEditable(env,user,planId);
  if (!plan.pathway.requirements.some(item => item.id === itemId)) throw new HttpError(404, 'Checklist item not found.');
  const result = complete
    ? (await env.DB.batch([env.DB.prepare(`INSERT INTO plan_checks (plan_id,item_id) SELECT id, ? FROM plans
      WHERE id = ? AND json_extract(snapshot,'$.revision') = ? ON CONFLICT(plan_id,item_id) DO NOTHING`).bind(itemId, planId, plan.pathway.revision),
      milestone(env,'First Preparation Step Completed',planId,user.id,{action:'checklist'})]))[0]
    : await write(env.DB, `DELETE FROM plan_checks WHERE plan_id = ? AND item_id = ?
      AND EXISTS (SELECT 1 FROM plans WHERE id = ? AND json_extract(snapshot,'$.revision') = ?)`, planId, itemId, planId, plan.pathway.revision);
  if (!result.meta.changes && (await ownerPlan(env, user, planId)).pathway.revision !== plan.pathway.revision) {
    throw new HttpError(409, 'Your checklist changed. Reload your plan.');
  }
  return json({ success: true });
}

export async function updates(env: Env, user: Member, id: string) {
  if (!id) {
    return json(await rows(env.DB, `SELECT u.id, u.note, u.created_at, p.title, save.id AS plan_id, r.update_id IS NOT NULL AS seen
      FROM pathway_updates u JOIN pathways p ON p.id = u.pathway_id
      JOIN plans save ON save.pathway_id = p.id AND save.user_id = ?
      LEFT JOIN read_updates r ON r.update_id = u.id AND r.user_id = save.user_id
      WHERE u.created_at >= save.created_at ORDER BY seen ASC,u.created_at DESC LIMIT 100`, user.id));
  }
  await write(env.DB, `INSERT OR IGNORE INTO read_updates SELECT ?, u.id FROM pathway_updates u
    JOIN plans p ON p.pathway_id = u.pathway_id AND p.user_id = ? AND u.created_at >= p.created_at WHERE u.id = ?`, user.id, user.id, id);
  return json({ success: true });
}

export async function setNote(env: Env,user: Member,planId: string,itemId: string,value) {
  await ownerPlan(env,user,planId);
  await requireEditable(env,user,planId);
  if (typeof value !== 'string' || value.length>4000) throw new HttpError(400,'Use up to 4,000 characters for a note.');
  if (itemId === null) {
    await write(env.DB,'UPDATE plans SET note=? WHERE id=? AND user_id=?',value.trim(),planId,user.id);
    return json({saved:true});
  }
  const result = await write(env.DB,`INSERT INTO step_notes(plan_id,item_id,note)
    SELECT p.id,?,? FROM plans p WHERE p.id=? AND p.user_id=? AND EXISTS
    (SELECT 1 FROM json_each(p.snapshot,'$.requirements') WHERE json_extract(value,'$.id')=?)
    ON CONFLICT(plan_id,item_id) DO UPDATE SET note=excluded.note`,itemId,value.trim(),planId,user.id,itemId);
  if (!result.meta.changes) throw new HttpError(404,'Checklist step not found.');
  return json({saved:true});
}
