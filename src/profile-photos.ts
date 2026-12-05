import type {Env} from './env.ts';
import {first,HttpError,readBytes,write} from './http.ts';

type Source = 'upload'|'google';

// Only this module resolves private avatar keys. The browser receives a session-scoped URL.
export async function storePhoto(env:Env,userId:string,source:Source,bytes:Uint8Array,mime:string,name?:string) {
  const key='profile-photos/'+userId+'/'+crypto.randomUUID();
  await write(env.DB,'INSERT INTO pending_avatar_objects VALUES (?,?)',key,Date.now());
  await env.DOCUMENTS.put(key,bytes,{httpMetadata:{contentType:mime,cacheControl:'private, no-store'}});
  // Switch the active photo only after R2 has accepted the entire file.
  const replace=name!==undefined ? '1' : "source='google'";
  const statements=[
    env.DB.prepare('INSERT OR IGNORE INTO deleted_document_objects SELECT object_key FROM member_avatars WHERE user_id=? AND '+replace).bind(userId),
    env.DB.prepare(`INSERT INTO member_avatars(user_id,object_key,source) VALUES (?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET object_key=excluded.object_key,source=excluded.source WHERE `+replace).bind(userId,key,source),
    env.DB.prepare('DELETE FROM pending_avatar_objects WHERE object_key=? AND EXISTS(SELECT 1 FROM member_avatars WHERE object_key=?)').bind(key,key)
  ];
  if (name!==undefined) statements.push(env.DB.prepare('UPDATE users SET name=?,chosen_name=1 WHERE id=?').bind(name,userId));
  if (source==='upload') statements.push(env.DB.prepare('DELETE FROM profile_photos WHERE user_id=?').bind(userId));
  await env.DB.batch(statements);
}

export async function copyGooglePhoto(env:Env,userId:string,picture:unknown) {
  if (typeof picture!=='string' || picture.length>2048 || !/^https:\/\/lh[0-9]+\.googleusercontent\.com\//.test(picture)) return;
  if (await first(env.DB,"SELECT 1 FROM member_avatars WHERE user_id=? AND source='upload'",userId)) return;
  const response=await fetch(picture,{redirect:'manual',signal:AbortSignal.timeout(5000)});
  if (!response.ok || Number(response.headers.get('Content-Length'))>1_000_000) throw new Error('Google photo unavailable');
  const bytes=await readBytes(response,1_000_000);
  let mime:string;
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) mime='image/jpeg';
  else if ([137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)) mime='image/png';
  else if (String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP') mime='image/webp';
  else throw new Error('Unsupported Google photo');
  await storePhoto(env,userId,'google',bytes,mime);
}

export async function memberPhoto(env:Env,user:{id:string}) {
  const key=await env.DB.prepare('SELECT object_key FROM member_avatars WHERE user_id=?').bind(user.id).first<string>('object_key');
  const object=key && await env.DOCUMENTS.get(key);
  if (!object) throw new HttpError(404,'Photo unavailable.');
  return new Response(object.body,{headers:{'Content-Type':object.httpMetadata.contentType,'Cache-Control':'private, no-store'}});
}

export async function maintainPhotos(env:Env) {
  const legacy=await env.DB.prepare('SELECT user_id,jpeg FROM profile_photos LIMIT 4').all<{user_id:string;jpeg:number[]}>();
  for (const row of legacy.results) await storePhoto(env,row.user_id,'upload',new Uint8Array(row.jpeg),'image/jpeg');
  const google=await env.DB.prepare('SELECT id,google_photo FROM users WHERE google_photo IS NOT NULL LIMIT 8').all<{id:string;google_photo:string}>();
  for (const row of google.results) {
    try {
      await copyGooglePhoto(env,row.id,row.google_photo);
      await write(env.DB,'UPDATE users SET google_photo=NULL WHERE id=? AND google_photo=?',row.id,row.google_photo);
    } catch { /* Retry a temporary provider failure on the next run. */ }
  }
  // A failed upload or a Google import superseded by an uploaded photo is private and unreferenced.
  const stale=await env.DB.prepare('SELECT object_key FROM pending_avatar_objects WHERE created_at<? LIMIT 50').bind(Date.now()-3600000).all<{object_key:string}>();
  for (const row of stale.results) {
    await env.DOCUMENTS.delete(row.object_key);
    await write(env.DB,'DELETE FROM pending_avatar_objects WHERE object_key=?',row.object_key);
  }
}
