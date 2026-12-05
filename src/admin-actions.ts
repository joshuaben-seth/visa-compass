import type {Member} from './types.ts';
import type {Env} from './env.ts';
import {HttpError,json,rows,write} from './http.ts';
import {staffPages} from './staff-pages.ts';

function describe(method:string,parts:string[]) {
  const [section,id,operation,file]=parts;
  const generic = {POST:'Create',PUT:'Update',PATCH:'Change',DELETE:'Remove'}[method];
  if (method==='GET') {
    if (section==='users' && id && operation!=='photo') return ['View user '+(operation || 'profile'),id];
    if (section==='support' && id==='reviews' && file) return ['View review document',file];
    return;
  }
  if (!generic) return;
  switch (section) {
    case 'pathways': return [({'human-review':'Mark pathway reviewed',archive:'Archive pathway',restore:'Restore pathway'})[operation] || generic+' pathway',id];
    case 'team': return [method==='PUT'?'Change staff page access':generic+' administrator',id];
    case 'invites': return [method==='DELETE'?'Revoke invitation':method==='PUT'?'Change invitation access':'Create invitation',id];
    case 'validation': return ['Update validation request',id];
    case 'providers': return ['Update visa provider settings',null];
    case 'billing': return ['Set billing price',operation];
    case 'support': return [({reviews:'Update document review',enquiries:'Reply to enquiry',settings:'Update review settings'})[id] || 'Update support',operation];
    case 'research': return [({job:method==='PATCH'?'Stop research job':'Start research job',preference:'Set research model',discover:'Discover pathways',detail:'Research pathway details'})[id] || 'Run research',null];
    default: return [generic+' request',null];
  }
}

// Record the attempt before the handler runs. An interrupted request retains an unconfirmed outcome.
export async function auditAdminAction(env:Env,user:Member,module:string,request:Request,url:URL,run:()=>Promise<Response>) {
  const entry=describe(request.method,url.pathname.split('/').slice(3));
  if (!entry || user?.role!=='admin' || !staffPages.some(([key])=>key===module)) return run();
  const [action,target]=entry;
  const record=await write(env.DB,'INSERT INTO admin_actions(actor_id,actor_email,module,action,target) VALUES(?,?,?,?,?)',
    user.id,user.email,module,action.slice(0,120),(target || '').slice(0,120));
  let status=500;
  try {
    const response=await run();
    status=response.status;
    return response;
  } catch(error) {
    if (error instanceof HttpError) status=error.status;
    throw error;
  } finally {
    // A finalization failure must not invite a retry of a mutation that already succeeded.
    await write(env.DB,'UPDATE admin_actions SET status=? WHERE id=?',status,record.meta.last_row_id)
      .catch(()=>console.error('Could not finalize admin action',record.meta.last_row_id));
  }
}

export async function adminActionLog(env:Env,url:URL) {
  if (url.pathname==='/api/admin/actions/administrators') {
    return json(await rows(env.DB,`SELECT a.actor_id,a.actor_email FROM admin_actions a
      JOIN (SELECT max(id) id FROM admin_actions GROUP BY actor_id) latest ON latest.id=a.id
      ORDER BY a.actor_email,a.actor_id`));
  }
  if (url.pathname!=='/api/admin/actions') throw new HttpError(404,'Log unavailable.');
  const filters:string[]=[];
  const values:(string|number)[]=[];
  const module=url.searchParams.get('module'), actor=url.searchParams.get('actor');
  if (module) {
    if (!staffPages.some(([key])=>key===module)) throw new HttpError(400,'Choose a listed module.');
    filters.push('module=?'); values.push(module);
  }
  if (actor) { filters.push('actor_id=?'); values.push(actor); }
  const older=url.searchParams.get('older'), newer=url.searchParams.get('newer');
  if (older!==null || newer!==null) {
    const cursor=older ?? newer;
    if (older!==null && newer!==null || !/^[1-9]\d*$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) throw new HttpError(400,'Choose a valid log page.');
    filters.push(newer ? 'id>?' : 'id<?'); values.push(Number(cursor));
  }
  const entries=await rows(env.DB,`SELECT id,created_at,actor_id,actor_email,module,action,target,status FROM admin_actions
    ${filters.length ? 'WHERE '+filters.join(' AND ') : ''} ORDER BY id ${newer?'ASC':'DESC'} LIMIT 26`,...values);
  const more=entries.length>25;
  const items=entries.slice(0,25);
  if (newer) items.reverse();
  return json({items,older:items.length && (newer || more) ? items.at(-1).id : null,
    newer:items.length && (older || newer && more) ? items[0].id : null});
}
