import {milestone} from './analytics.ts';
import type { Env } from './env.ts';
import type { Member } from './types.ts';
import {validateTag} from './document-tags.ts';
import { body, first, HttpError, json, rate, readBytes, rows, text, write } from './http.ts';
import { requireEditable } from './access.ts';
import { ownerPlan } from './plans.ts';

const maxSize = 999_999;
const formats = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff]
};
const objectKey = doc => doc.user_id + '/' + doc.id;

export async function readUpload(request: Request,env: Env,user: Member,limit:number,sizeMessage:string) {
  const mime = request.headers.get('Content-Type');
  if (!Object.hasOwn(formats, mime)) throw new HttpError(415, 'Choose a PDF, PNG, or JPEG file.');
  if (Number(request.headers.get('Content-Length')) > limit) throw new HttpError(413, sizeMessage);
  let name;
  try { name = decodeURIComponent(request.headers.get('X-Filename') ?? ''); } catch { throw new HttpError(400, 'The file name is invalid.'); }
  name = text(name, 180, 'File name').replace(/[\x00-\x1f\x7f/\\]/g, '_');
  await rate(env, 'upload:' + user.id, 30, 60 * 60_000);
  const bytes = await readBytes(request, limit);
  if (!formats[mime].every((value, index) => bytes[index] === value)) throw new HttpError(415, 'The file does not match its declared format.');
  return {name,mime,bytes};
}

export async function upload(request: Request, env: Env, user: Member, planId: string, itemId: string) {
  const plan = await ownerPlan(env, user, planId);
  await requireEditable(env, user, planId);
  if (!plan.pathway.requirements.some(item => item.id === itemId && item.document)) {
    throw new HttpError(404, 'This checklist item does not accept files.');
  }
  if (request.headers.get('Content-Type') === 'application/json') {
    const {documentId} = await body(request);
    if (typeof documentId !== 'string') throw new HttpError(400,'Choose a saved file.');
    const result = await write(env.DB,`INSERT INTO document_links(plan_id,item_id,document_id)
      SELECT p.id,?,d.id FROM plans p JOIN documents d ON d.user_id=p.user_id
      WHERE p.id=? AND p.user_id=? AND d.id=? AND d.status='ready' AND json_extract(p.snapshot,'$.revision')=?
      ON CONFLICT DO UPDATE SET document_id=excluded.document_id`,itemId,planId,user.id,documentId,plan.pathway.revision);
    if (!result.meta.changes) throw new HttpError(404,'File or checklist step unavailable.');
    return json({attached:true});
  }
  const tag = validateTag(request.headers.get('X-Document-Tag'));
  const {name,mime,bytes} = await readUpload(request,env,user,maxSize,'Choose a file under 1 MB.');
  const id = crypto.randomUUID();
  const result = await write(env.DB, `INSERT INTO documents (id,user_id,plan_id,item_id,name,mime,size,tag)
    SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM documents WHERE user_id = ?) < 30
    AND EXISTS (SELECT 1 FROM plans WHERE id = ? AND json_extract(snapshot,'$.revision') = ?)`,
  id, user.id, plan.id, itemId, name, mime, bytes.length, tag, user.id, plan.id, plan.pathway.revision);
  if (!result.meta.changes) throw new HttpError(409, 'The vault is full or your checklist changed. Reload your plan and check your storage.');
  const key = objectKey({ id, user_id: user.id });
  try {
    await env.DOCUMENTS.put(key, bytes, { httpMetadata: { contentType: mime } });
    const [saved] = await env.DB.batch([
      env.DB.prepare("UPDATE documents SET status='ready' WHERE id=? AND plan_id=? AND status='pending'").bind(id,planId),
      env.DB.prepare("INSERT INTO document_links SELECT plan_id,item_id,id FROM documents WHERE id=? AND status='ready'").bind(id),
      milestone(env,'First Preparation Step Completed',planId,user.id,{action:'upload'})
    ]);
    if (!saved.meta.changes) throw new HttpError(409,'This application was removed during upload.');
  } catch (error) {
    try {
      await env.DOCUMENTS.delete(key);
      await write(env.DB, "DELETE FROM documents WHERE id = ? AND status = 'pending'", id);
    } catch {
      console.error('Upload cleanup deferred');
    }
    throw error;
  }
  return json({ id }, 201);
}

export async function documentRoute(env: Env, user: Pick<Member, "id">, method: string, id: string, request: Request) {
  if (method === 'GET' && !id) return json(await rows(env.DB, `SELECT d.id, d.tag, d.item_id, d.plan_id, d.name, d.mime, d.size, d.created_at, p.title
    FROM documents d LEFT JOIN plans pl ON pl.id = d.plan_id LEFT JOIN pathways p ON p.id = pl.pathway_id
    WHERE d.user_id = ? AND d.status = 'ready' ORDER BY d.created_at DESC`, user.id));
  if (!id) throw new HttpError(404, 'Document not found.');
  const doc = await first(env.DB, "SELECT * FROM documents WHERE id = ? AND user_id = ? AND status IN ('ready','deleting')", id, user.id);
  if (!doc) {
    if (method === 'DELETE') return json({ success: true });
    throw new HttpError(404, 'Document not found.');
  }
  if (method === 'PATCH' && doc.status === 'ready') {
    const {tag} = await body(request);
    const result=await write(env.DB,`UPDATE documents SET tag=?1 WHERE id=?2 AND user_id=?3
      AND (?1='passport' OR NOT EXISTS (SELECT 1 FROM member_passports WHERE document_id=?2))`,validateTag(tag),id,user.id);
    if (!result.meta.changes) throw new HttpError(409,'Remove the passport from your profile before changing its document type.');
    return json({saved:true});
  }
  const key = objectKey(doc);
  if (method === 'DELETE') {
    await write(env.DB, "UPDATE documents SET status = 'deleting' WHERE id = ?", id);
    await env.DOCUMENTS.delete(key);
    await write(env.DB, "DELETE FROM documents WHERE id = ? AND status = 'deleting'", id);
    return json({ success: true });
  }
  if (method !== 'GET' || doc.status !== 'ready') throw new HttpError(404, 'Document not found.');
  const object = await env.DOCUMENTS.get(key);
  if (!object) throw new HttpError(404, 'File not found.');
  const filename = encodeURIComponent(doc.name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
  const inlineImage = new URL(request.url).searchParams.get('preview')==='image' && ['image/jpeg','image/png'].includes(doc.mime);
  return new Response(object.body, { headers: {
    'Content-Type': inlineImage ? doc.mime : 'application/octet-stream',
    'Content-Disposition': (inlineImage ? 'inline' : 'attachment') + "; filename*=UTF-8''" + filename,
    'Content-Length': String(object.size)
  }});
}

async function purgeDeletedObjects(env: Env) {
  const objects = await rows(env.DB,'SELECT object_key FROM deleted_document_objects LIMIT 100');
  for (const {object_key} of objects) {
    await env.DOCUMENTS.delete(object_key);
    await write(env.DB,'DELETE FROM deleted_document_objects WHERE object_key=?', object_key);
  }
}

export async function deleteApplication(env: Env,user: Member,id: string,ctx: ExecutionContext) {
  if(await first(env.DB,"SELECT id FROM service_orders WHERE user_id=? AND plan_id=? AND state IN ('paid','staff_queue','applicant','awaiting_funds','fee_due','attention','extra_fee','reconciling')",user.id,id)) throw new HttpError(409,'This application has a paid service in progress. Contact support before deleting it.');
  const statement = sql => env.DB.prepare(sql).bind(user.id,id);
  const exclusive = "user_id=? AND plan_id=? AND tag IS NULL AND NOT EXISTS (SELECT 1 FROM document_links l WHERE l.document_id=documents.id AND l.plan_id<>documents.plan_id)";
  await env.DB.batch([
    statement("INSERT OR IGNORE INTO deleted_document_objects SELECT user_id || '/' || id FROM documents WHERE " + exclusive),
    statement("DELETE FROM documents WHERE " + exclusive),
    statement('UPDATE users SET free_application=NULL WHERE id=? AND free_application=?'),
    statement('DELETE FROM plans WHERE user_id=? AND id=?')
  ]);
  ctx.waitUntil(purgeDeletedObjects(env));
  return json({deleted:true});
}

export async function cleanup(env: Env) {
  await purgeDeletedObjects(env);
  const stale = await rows(env.DB, `SELECT id, user_id FROM documents
    WHERE status IN ('pending','deleting') AND (status = 'deleting' OR created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour'))
    ORDER BY created_at LIMIT 100`);
  for (const doc of stale) {
    await env.DOCUMENTS.delete(objectKey(doc));
    await write(env.DB, "DELETE FROM documents WHERE id = ? AND status IN ('pending','deleting')", doc.id);
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM auth_challenges WHERE expires_at <= ?').bind(Date.now())
  ]);
}
