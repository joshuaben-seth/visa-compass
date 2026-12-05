import type { Env } from './env.ts';
import type { Member } from './types.ts';
import countries from './countries.json' with {type:'json'};
import {storePhoto} from './profile-photos.ts';
import {readUpload} from './documents.ts';
import { body, first, HttpError, json, text, write } from './http.ts';

export async function changePassport(request:Request, env: Env, user: Member, code: string) {
  if (!countries.some(country => country.code === code)) throw new HttpError(400,'Choose a listed issuing country.');
  if (request.method==='DELETE') {
    await write(env.DB,'DELETE FROM member_passports WHERE user_id=? AND country_code=?',user.id,code);
    return json({saved:true});
  }
  const {name,mime,bytes}=await readUpload(request,env,user,10_000_000,'Choose a passport file up to 10 MB.');
  const id=crypto.randomUUID();
  const key=user.id+'/'+id;
  const pending=await write(env.DB,`INSERT INTO documents(id,user_id,item_id,name,mime,size,tag)
    SELECT ?,?,'passport',?,?,?,'passport' WHERE (SELECT count(*) FROM documents WHERE user_id=?)<30`,id,user.id,name,mime,bytes.length,user.id);
  if (!pending.meta.changes) throw new HttpError(409,'Your document vault is full.');
  try {
    await env.DOCUMENTS.put(key,bytes,{httpMetadata:{contentType:mime}});
    const [linked]=await env.DB.batch([
      env.DB.prepare(`INSERT INTO member_passports(user_id,country_code,document_id) VALUES (?,?,?)
        ON CONFLICT(user_id,country_code) DO UPDATE SET document_id=excluded.document_id WHERE document_id IS NULL`).bind(user.id,code,id),
      env.DB.prepare(`UPDATE documents SET status='ready' WHERE id=?1 AND EXISTS (SELECT 1 FROM member_passports WHERE document_id=?1)`).bind(id)
    ]);
    if (!linked.meta.changes) throw new HttpError(409,'A copy is already saved for this passport.');
  } catch (error) {
    // A committed upload must survive a lost database response.
    const row=await first(env.DB,'SELECT status FROM documents WHERE id=?',id);
    if (row?.status!=='ready') {
      await env.DOCUMENTS.delete(key);
      await write(env.DB,"DELETE FROM documents WHERE id=? AND status='pending'",id);
      throw error;
    }
  }
  return json({id},201);
}

export async function saveIdentity(request:Request,env:Env,user:Member) {
  const input=await body(request,400_000);
  const name=text(input.name,80,'Name');
  if (input.photo !== undefined) {
    if (typeof input.photo!=='string') throw new HttpError(400,'Choose a profile photo.');
    let bytes:Uint8Array;
    try { bytes=Uint8Array.from(atob(input.photo),c=>c.charCodeAt(0)); } catch { throw new HttpError(400,'Choose a readable photo.'); }
    if (bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255 || bytes.at(-2)!==255 || bytes.at(-1)!==217) throw new HttpError(415,'Choose a JPEG photo.');
    await storePhoto(env,user.id,'upload',bytes,'image/jpeg',name);
  } else await write(env.DB,'UPDATE users SET name=?,chosen_name=1 WHERE id=?',name,user.id);
  return json({saved:true});
}

export async function memberProfile(env: Env, user: Member) {
  const query = (sql: string) => env.DB.prepare(sql).bind(user.id);
  const [passports,history,suggestions,identity] = await env.DB.batch<Record<string,unknown>>([
    query(`SELECT p.country_code,d.id,d.name,d.mime FROM member_passports p LEFT JOIN documents d ON d.id=p.document_id AND d.status='ready' WHERE p.user_id=? ORDER BY p.country_code`),
    query(`SELECT p.id,p.title,p.country,p.category,h.last_viewed FROM member_pathway_history h
      JOIN pathways p ON p.id=h.pathway_id WHERE h.user_id=? AND p.published=1 AND p.archived=0
      ORDER BY h.last_viewed DESC,p.title LIMIT 12`),
    query(`WITH held AS (SELECT country_code FROM member_passports WHERE user_id=?1),
      interests AS (SELECT p.category FROM member_pathway_history h JOIN pathways p ON p.id=h.pathway_id
        WHERE h.user_id=?1 GROUP BY p.category)
      SELECT p.id,p.title,p.country,p.category,json_array_length(p.passport_countries)>0 AS passport_match,
        p.category IN interests AS interest_match
      FROM pathways p WHERE p.published=1 AND p.archived=0 AND p.country_code NOT IN held
        AND (p.passport_countries='[]' OR EXISTS (SELECT 1 FROM json_each(p.passport_countries) WHERE value IN held))
        AND NOT EXISTS (SELECT 1 FROM plans WHERE user_id=?1 AND pathway_id=p.id)
        AND NOT EXISTS (SELECT 1 FROM member_pathway_history WHERE user_id=?1 AND pathway_id=p.id)
      ORDER BY passport_match DESC,interest_match DESC,p.reviewed_on DESC,p.country,p.title LIMIT 4`),
    query(`SELECT CASE WHEN chosen_name=0 AND google_sub IS NULL AND name=substr(email,1,instr(email,'@')-1) THEN '' ELSE name END AS name,
      created_at,CASE WHEN EXISTS(SELECT 1 FROM member_avatars WHERE user_id=?1) THEN '/api/profile/photo' END AS photo,
      (SELECT count(*) FROM member_pathway_history WHERE user_id=?1) AS viewed,
      (SELECT count(*) FROM documents WHERE user_id=?1 AND status='ready') AS files
      FROM users WHERE id=?1`)
  ]);
  return json({...identity.results[0],passportFiles:passports.results,passports:passports.results.map(row=>row.country_code),history:history.results,suggestions:suggestions.results});
}
