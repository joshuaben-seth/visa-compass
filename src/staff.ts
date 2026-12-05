import {staffPages} from './staff-pages.ts';
import type { Env } from './env.ts';
import type { Member } from './types.ts';
import countryCatalog from './countries.json' with { type: 'json' };
import { body, first, HttpError, json, matchesETag, rate, rows, text, write } from './http.ts';
import { inviteDigest, sendInvite } from './integrations.ts';

export async function requestValidation(request: Request, env: Env, user: Member, id: string) {
  const exists = await first(env.DB, `SELECT p.id FROM pathways p
    WHERE p.id=? AND p.published=1 AND p.archived=0`, id);
  if (!exists) throw new HttpError(404, 'Pathway not found.');
  const input = await body(request);
  const reason = text(input.reason ?? '', 600, 'Reason', false);
  await rate(env, 'requests:' + user.id, 10, 24 * 60 * 60_000);
  const result = await write(env.DB, 'INSERT OR IGNORE INTO validation_requests (id,pathway_id,user_id,reason) VALUES (?,?,?,?)',
    crypto.randomUUID(), id, user.id, reason);
  return json({ created: Boolean(result.meta.changes) }, result.meta.changes ? 201 : 200);
}

export async function myReviews(env: Env,user: Member,request: Request) {
  if (!user) throw new HttpError(401,'Sign in to access your workspace.');
  const etag = '"' + user.id + '.' + (user.review_version ?? 'initial') + '"';
  if (matchesETag(request, etag)) return new Response(null,{status:304,headers:{ETag:etag}});
  const response = json(await rows(env.DB,`SELECT r.id,r.pathway_id,p.title,r.created_at,r.closed_at,r.reply,r.seen,
    CASE WHEN r.state='open' AND r.reviewing=1 THEN 'reviewing' ELSE r.state END AS state
    FROM validation_requests r JOIN pathways p ON p.id=r.pathway_id
    WHERE r.user_id=? ORDER BY r.created_at DESC,r.rowid DESC`,user.id));
  response.headers.set('ETag',etag);
  return response;
}

export async function readReview(env: Env,user: Member,id: string) {
  const result=await write(env.DB,"UPDATE validation_requests SET seen=1 WHERE id=? AND user_id=? AND state!='open'",id,user.id);
  if (!result.meta.changes) throw new HttpError(404,'Review outcome unavailable.');
  return json({success:true});
}

function selectedPages(value: unknown) {
  if (!Array.isArray(value) || value.some(page => !staffPages.some(([key]) => page === key))) {
    throw new HttpError(400,'Choose valid backoffice pages.');
  }
  return JSON.stringify([...new Set(value)]);
}

async function invitations(request: Request, env: Env, user: Member, url: URL) {
  const input = await body(request);
  const email = text(input.email, 254, 'Email address').toLowerCase();
  if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  await rate(env, 'invite:' + user.id, 15, 60 * 60_000);
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join('');
  const digest = await inviteDigest(token);
  await write(env.DB, 'INSERT INTO staff_invites (digest,email,sent_by,expires_at,owner_issued,pages) VALUES (?,?,?,?,1,?)', digest, email, user.id, Date.now() + 48 * 3600_000,selectedPages(input.pages ?? []));
  const link = (env.APP_ORIGIN || url.origin) + '/#/invite/' + token;
  const sent = await sendInvite(env, email, link, token.slice(0, 32)).catch(() => false);
  return json({ sent, ...(!sent && { link }) }, 201);
}

export async function staffRoute(request: Request, env: Env, user: Member, url: URL) {
  if (user?.role !== 'admin') throw new HttpError(user ? 403 : 401, 'Backoffice access requires an administrator account.');
  const method = request.method;
  const segments = url.pathname.split('/').slice(3);
  const [section, id, action] = segments;
  if (['team','invites'].includes(section) && !user.canManageTeam && !(section==='team' && method==='GET' && !id)) throw new HttpError(403,'Only the owner can manage administrators.');
  if (section === 'team' && !id && method === 'GET') {
    if (!user.canManageTeam) return json(await rows(env.DB,'SELECT email FROM backoffice_admins ORDER BY owner DESC,email'));
    const admins = await rows(env.DB,'SELECT id,email,owner,pages FROM backoffice_admins ORDER BY owner DESC,email');
    return json(admins.map(row=>({...row,pages:JSON.parse(row.pages)})));
  }
  if (section === 'team' && !id && method === 'POST') {
    const input = await body(request);
    const email = text(input.email,254,'Email address').toLowerCase();
    if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) throw new HttpError(400,'Enter a valid email address.');
    const result = await write(env.DB,'INSERT OR IGNORE INTO backoffice_admins(email,pages) VALUES (?,?)',email,selectedPages(input.pages ?? []));
    return json({added:Boolean(result.meta.changes)},result.meta.changes ? 201 : 200);
  }
  if (section === 'team' && /^\d+$/.test(id || '') && !action && method === 'PUT') {
    const {pages} = await body(request);
    const result = await write(env.DB,'UPDATE backoffice_admins SET pages=? WHERE id=? AND owner=0',selectedPages(pages),id);
    if (!result.meta.changes) throw new HttpError(409,'Choose a current delegated administrator.');
    return json({saved:true});
  }
  if (section === 'team' && /^\d+$/.test(id || '') && !action && method === 'DELETE') {
    const [,removed] = await env.DB.batch([
      env.DB.prepare('UPDATE staff_invites SET revoked=1 WHERE lower(email)=(SELECT email FROM backoffice_admins WHERE id=? AND owner=0)').bind(id),
      env.DB.prepare('DELETE FROM backoffice_admins WHERE id=? AND owner=0').bind(id)
    ]);
    if (!removed.meta.changes) throw new HttpError(409,'Only a delegated administrator can be removed.');
    return json({removed:true});
  }
  if (section === 'countries' && !id && method === 'GET') {
    return json(countryCatalog);
  }
  if (section === 'validation' && !id && method === 'GET') {
    const requests = await rows(env.DB, `SELECT r.*,p.title,p.country FROM validation_requests r JOIN pathways p ON p.id=r.pathway_id
      ORDER BY r.state='open' DESC,r.created_at DESC LIMIT 100`);
    return json({requests});
  }
  if (section === 'validation' && id && !action && method === 'PUT') {
    const input = await body(request);
    if (!['resolved','dismissed','open','reviewing'].includes(input.state)) throw new HttpError(400, 'Choose a request status.');
    const note = text(input.note ?? '', 600, 'Staff note', false);
    const reply=text(input.reply ?? '',600,'Reply to requester',false);
    const state=input.state==='reviewing'?'open':input.state;
    const result = await write(env.DB, `UPDATE OR IGNORE validation_requests SET
      seen=CASE WHEN state<>? OR reply<>? THEN 0 ELSE seen END,
      closed_at=CASE WHEN ?='open' THEN NULL WHEN state=? AND reply=? THEN closed_at ELSE strftime('%Y-%m-%dT%H:%M:%fZ','now') END,
      state=?,reviewing=?,staff_note=?,reply=? WHERE id=?`,state,reply,state,state,reply,state,input.state==='reviewing'?1:0,note,reply,id);
    if (!result.meta.changes) throw new HttpError(409, 'The request could not be updated. Check for a newer open request.');
    return json({ success: true });
  }
  if (section === 'invites' && !id && method === 'POST') return invitations(request, env, user, url);
  if (section === 'invites' && !id && method === 'GET') {
    return json({
      emailEnabled: Boolean(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL),
      invites: (await rows(env.DB, `SELECT pages,replace(substr(digest,1,16),'/','_') AS id,email,expires_at,redeemed_by,revoked,created_at
        FROM staff_invites WHERE owner_issued=1 ORDER BY created_at DESC LIMIT 50`)).map(invite=>({...invite,pages:JSON.parse(invite.pages)}))
    });
  }
  if (section === 'invites' && id && !action && method === 'PUT') {
    const {pages} = await body(request);
    const result = await write(env.DB,`UPDATE staff_invites SET pages=? WHERE substr(digest,1,16)=?
      AND owner_issued=1 AND revoked=0 AND redeemed_by IS NULL AND expires_at>?`,selectedPages(pages),id.replaceAll('_','/'),Date.now());
    if (!result.meta.changes) throw new HttpError(409,'This invitation is no longer pending.');
    return json({saved:true});
  }
  if (section === 'invites' && id && !action && method === 'DELETE') {
    const result = await write(env.DB, 'UPDATE staff_invites SET revoked=1 WHERE substr(digest,1,16)=? AND redeemed_by IS NULL', id.replaceAll('_','/'));
    if (!result.meta.changes) throw new HttpError(409, 'This invitation is no longer pending.');
    return json({ success: true });
  }
  throw new HttpError(404, 'Backoffice action not found.');
}
