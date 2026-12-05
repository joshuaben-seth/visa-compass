import {billingMode} from './access.ts';
import type {Env} from './env.ts';
import {first,rows,json,HttpError} from './http.ts';
import {memberPhoto} from './profile-photos.ts';
import {staffPages} from './staff-pages.ts';

const pageSize = 25;
const applications = '(SELECT count(*) FROM plans p WHERE p.user_id=u.id)';
const projection = `u.id,u.name,u.email,u.created_at,
  CASE WHEN a.owner=1 THEN 'Owner' WHEN a.id IS NOT NULL THEN 'Staff' ELSE 'Member' END AS role,
  EXISTS(SELECT 1 FROM billing_orders b WHERE b.user_id=u.id AND b.mode=?1 AND b.paid_until>?2) AS paid,
  ${applications} AS applications`;
const accounts = 'FROM users u LEFT JOIN backoffice_admins a ON a.email=u.email AND u.email<>\'\'';

const histories = {
  applications: `SELECT json_extract(p.snapshot,'$.title') AS Pathway,json_extract(p.snapshot,'$.country') AS Destination,
    coalesce(json_extract(p.snapshot,'$.application_passport'),'') AS Passport,
    (SELECT count(*) FROM plan_checks c WHERE c.plan_id=p.id)||' / '||json_array_length(p.snapshot,'$.requirements') AS Progress,
    p.created_at AS Started FROM plans p WHERE p.user_id=? ORDER BY p.created_at DESC,p.id`,
  documents: `SELECT name AS Filename,tag AS Type,mime AS Format,size AS Bytes,created_at AS Uploaded
    FROM documents WHERE user_id=? AND status='ready' ORDER BY created_at DESC,id`,
  activity: `SELECT p.title AS Pathway,p.country AS Destination,p.category AS Purpose,h.last_viewed AS Viewed
    FROM member_pathway_history h JOIN pathways p ON p.id=h.pathway_id WHERE h.user_id=? ORDER BY h.last_viewed DESC,p.id`,
  billing: `SELECT b.created AS Created,b.mode AS Environment,b.state AS Order_state,b.status AS Subscription,
    price.amount||' '||price.currency AS Price,nullif(b.paid_until,0) AS Paid_until FROM billing_orders b
    JOIN billing_prices price ON price.id=b.price_id WHERE b.user_id=? ORDER BY b.created DESC,b.id`,
  support: `SELECT * FROM (
    SELECT 'Document review' AS Request,p.title AS Pathway,r.state AS Status,r.created_at AS Created
      FROM document_reviews r JOIN plans s ON s.id=r.plan_id JOIN pathways p ON p.id=s.pathway_id WHERE r.user_id=?1
    UNION ALL SELECT 'Processing enquiry',p.title,CASE WHEN e.reply='' THEN 'Awaiting reply' ELSE 'Answered' END,e.created_at
      FROM processing_enquiries e JOIN plans s ON s.id=e.plan_id JOIN pathways p ON p.id=s.pathway_id WHERE s.user_id=?1
    UNION ALL SELECT 'Revalidation',p.title,CASE WHEN r.state='open' AND r.reviewing=1 THEN 'reviewing' ELSE r.state END,r.created_at
      FROM validation_requests r JOIN pathways p ON p.id=r.pathway_id WHERE r.user_id=?1)
    ORDER BY datetime(Created) DESC,Pathway,Request,Created,Status`,
  notices: `SELECT policy AS Notice,version AS Version,accepted_at AS Accepted FROM policy_acceptances
    WHERE subject='user:'||? ORDER BY accepted_at DESC,policy,version`
};

function pageNumber(url: URL) {
  const value = Number(url.searchParams.get('page') || 1);
  if (!Number.isSafeInteger(value) || value<1 || value>1000000) throw new HttpError(400,'Choose a valid page.');
  return value;
}

export async function registeredUsers(env:Env,url:URL) {
  const [, , , , id, section, ...extra] = url.pathname.split('/');
  if (extra.length) throw new HttpError(404,'Page unavailable.');
  const page = pageNumber(url);
  const offset = (page-1)*pageSize;
  if (id) {
    if (section==='photo') return memberPhoto(env,{id});
    if (section && !Object.hasOwn(histories,section)) throw new HttpError(404,'Profile section unavailable.');
    const identity = await first(env.DB,`SELECT ${projection},a.pages,u.google_sub IS NOT NULL AS google,
      (SELECT handle FROM passkey_accounts WHERE user_id=u.id) AS handle,
      (SELECT source FROM member_avatars WHERE user_id=u.id) AS photo,
      (SELECT count(*) FROM documents WHERE user_id=u.id AND status='ready') AS files,
      (SELECT max(last_viewed) FROM member_pathway_history WHERE user_id=u.id) AS last_viewed,
      (SELECT json_group_array(country_code) FROM member_passports WHERE user_id=u.id) AS passports,
      (SELECT title FROM pathways JOIN plans ON plans.pathway_id=pathways.id WHERE plans.id=u.free_application AND plans.user_id=u.id) AS free_plan
      ${accounts} WHERE u.id=?3`,billingMode(env),Date.now(),id);
    if (!identity) throw new HttpError(404,'Registered user unavailable.');
    identity.passports = JSON.parse(identity.passports);
    identity.pages = identity.role==='Owner' ? staffPages.map(([key])=>key) : JSON.parse(identity.pages || '[]');
    const records = section ? await rows(env.DB,histories[section]+' LIMIT ? OFFSET ?',id,pageSize+1,offset) : [];
    return json({identity,records:records.slice(0,pageSize),more:records.length>pageSize,page});
  }
  const clauses:string[] = [];
  const bindings:(string|number)[] = [billingMode(env),Date.now()];
  const query = (url.searchParams.get('q') || '').trim();
  if (query.length>254) throw new HttpError(400,'Search using up to 254 characters.');
  if (query) {
    bindings.push(query);
    clauses.push('(instr(lower(u.name),lower(?3)) OR instr(lower(u.email),lower(?3)) OR u.id=?3)');
  }
  const passport = url.searchParams.get('passport');
  if (passport) {
    if (!/^[A-Z]{2}$/.test(passport)) throw new HttpError(400,'Choose a passport country.');
    bindings.push(passport);
    clauses.push('EXISTS(SELECT 1 FROM member_passports m WHERE m.user_id=u.id AND m.country_code=?'+bindings.length+')');
  }
  const filters = {
    role:{Member:'a.id IS NULL',Staff:'a.id IS NOT NULL AND a.owner=0',Owner:'a.owner=1'},
    subscription:{Paid:'paid=1',Free:'paid=0'},
    applications:{Started:'EXISTS(SELECT 1 FROM plans p WHERE p.user_id=u.id)',None:'NOT EXISTS(SELECT 1 FROM plans p WHERE p.user_id=u.id)'}
  };
  for (const [key,options] of Object.entries(filters)) {
    const value = url.searchParams.get(key);
    if (!value) continue;
    if (!Object.hasOwn(options,value)) throw new HttpError(400,'Choose a listed filter.');
    clauses.push(options[value]);
  }
  const list = await rows(env.DB,`SELECT ${projection} ${accounts}
    ${clauses.length ? 'WHERE '+clauses.join(' AND ') : ''} ORDER BY u.created_at DESC,u.id LIMIT ? OFFSET ?`,
    ...bindings,pageSize+1,offset);
  return json({users:list.slice(0,pageSize),more:list.length>pageSize,page});
}
