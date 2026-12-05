import {enrichPathway} from './visa-catalogue.ts';
import type { Env } from './env.ts';
import type { Member } from './types.ts';
import { first, HttpError, json } from './http.ts';
import { unpack } from './directory.ts';

const day = 86_400_000;
export const billingMode = (env) => (env.BACHS_MODE === 'live' ? 'live' : 'sandbox');
export async function subscribed(env: Env, user: Member) {
  return Boolean(
    user &&
    (await first(
      env.DB,
      'SELECT 1 FROM billing_orders WHERE user_id=? AND mode=? AND paid_until>? LIMIT 1',
      user.id,
      billingMode(env),
      Date.now()
    ))
  );
}

export function guestIdentity(request: Request) {
  const secure = new URL(request.url).protocol === 'https:';
  const name = secure ? '__Host-vc-visitor' : 'vc-visitor';
  const value = (request.headers.get('Cookie') || '')
    .split(/;\s*/)
    .find((item) => item.startsWith(name + '='))
    ?.slice(name.length + 1);
  if (/^[0-9a-f-]{36}$/.test(value || '')) return { id: value };
  const id = crypto.randomUUID();
  return {
    id,
    cookie: name + '=' + id + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000' + (secure ? '; Secure' : '')
  };
}

export async function openPathway(env: Env, user: Member, id: string, guest?: {id:string}) {
  const row = await first(
    env.DB,
    `SELECT p.* FROM visible_pathways p
    WHERE p.id=? AND p.published=1 AND p.archived=0`,
    id
  );
  if (!row) throw new HttpError(404, 'This pathway is unavailable.');
  const pathway = await enrichPathway(env,unpack(row));
  async function opened(remaining: number | null) {
    if (user) await env.DB.prepare(`INSERT INTO member_pathway_history VALUES (?,?,?)
      ON CONFLICT(user_id,pathway_id) DO UPDATE SET last_viewed=max(last_viewed,excluded.last_viewed)`)
      .bind(user.id,id,Date.now()).run();
    return {pathway,remaining};
  }
  if (await subscribed(env, user)) return opened(null);
  const viewer = user ? 'member:' + user.id : 'guest:' + guest.id;
  const limit = user ? 3 : 2;
  const now = Date.now();
  const db = env.DB;
  const [, , views] = await db.batch<{pathway_id:string;opened:number}>([
    db.prepare('DELETE FROM pathway_views WHERE viewer=? AND opened<=?').bind(viewer, user ? now - day : 0),
    db
      .prepare(
        `INSERT OR IGNORE INTO pathway_views SELECT ?,?,? WHERE
      (SELECT count(*) FROM pathway_views WHERE viewer=?)<?`
      )
      .bind(viewer, id, now, viewer, limit),
    db.prepare('SELECT pathway_id,opened FROM pathway_views WHERE viewer=? ORDER BY opened').bind(viewer)
  ]);
  if (!views.results.some((item) => item.pathway_id === id)) {
    const error = new HttpError(
      user ? 402 : 401,
      user ? 'Your three free pathway views are in use.' : 'Create a free account to read this pathway.'
    );
    error.details = {
      gate: user ? 'subscription' : 'signup',
      title: row.title,
      nextView: user ? views.results[0].opened + day : null
    };
    throw error;
  }
  return opened(limit - views.results.length);
}

// Queries supply ?1 = member, ?2 = plan, ?3 = billing mode and ?4 = current time.
export const editableCondition = `EXISTS (SELECT 1 FROM billing_orders WHERE user_id=?1 AND mode=?3 AND paid_until>?4)
  OR users.free_application=?2 OR NOT EXISTS (SELECT 1 FROM plans WHERE user_id=?1 LIMIT 1 OFFSET 1)`;

export async function editableApplication(env: Env,user: Member,id: string) {
  const row = await first(env.DB,'SELECT ('+editableCondition+') AS editable FROM users WHERE id=?1',
    user.id,id,billingMode(env),Date.now());
  return Boolean(row?.editable);
}

export async function requireEditable(env: Env, user: Member, id: string) {
  if (!(await editableApplication(env, user, id)))
    throw new HttpError(409, 'Choose your editable application in Applications.');
}

export async function chooseApplication(env: Env, user: Member, id: string) {
  if (await subscribed(env, user)) throw new HttpError(409, 'All your applications are editable.');
  const result = await first(
    env.DB,
    `UPDATE users SET free_application=? WHERE id=? AND free_application IS NULL
    AND (SELECT count(*) FROM plans WHERE user_id=users.id)>1
    AND EXISTS (SELECT 1 FROM plans WHERE id=? AND user_id=?) RETURNING id`,
    id,
    user.id,
    id,
    user.id
  );
  if (!result)
    throw new HttpError(409, 'An editable application has already been chosen or the application is unavailable.');
  return json({ success: true });
}
