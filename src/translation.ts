import type { Env } from './env.ts';
import {francAll} from 'franc-min';
import {body,HttpError,json,rate} from './http.ts';

export async function translate(env: Env,phrases,target,source) {
  if (!env.GOOGLE_TRANSLATE_API_KEY) {
    const separator='\n'+crypto.randomUUID()+'\n';
    const response=await fetch('https://www.apertium.org/apy/translate',{
      method:'POST',body:new URLSearchParams({langpair:source+'|'+(target==='hr'?'hbs_HR':target),q:phrases.join(separator),markUnknown:'no'}),
      signal:AbortSignal.timeout(25000)
    }).catch(()=>{throw new HttpError(503,'Translation timed out. Try again.');});
    const result=response.ok && await response.json<{responseData?:{translatedText?:string}}>();
    const lines=result.responseData?.translatedText?.split(separator);
    if (!lines || lines.length!==phrases.length) throw new HttpError(503,'This translation is unavailable. Try again.');
    return lines;
  }
  const response = await fetch('https://translation.googleapis.com/language/translate/v2',{
    method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':env.GOOGLE_TRANSLATE_API_KEY},
    body:JSON.stringify({q:phrases,target,source,format:'text',model:'nmt'}),signal:AbortSignal.timeout(25000)
  }).catch(()=>{throw new HttpError(503,'Translation timed out. Try again.');});
  const translations = response.ok && (await response.json<{data?:{translations?:{translatedText:string}[]}}>()).data?.translations;
  if (!Array.isArray(translations) || translations.length!==phrases.length || translations.some(x=>typeof x.translatedText!=='string'))
    throw new HttpError(503,'Translation is temporarily unavailable. Try again.');
  return translations.map(x=>x.translatedText);
}

export async function translatePage(request: Request,env: Env) {
  const {phrases,target}=await body(request,32000);
  if (!Array.isArray(phrases) || !phrases.length || phrases.length>96 || phrases.some(s=>typeof s!=='string'||!s.trim()) ||
      phrases.join('').length>6000 || typeof target!=='string' || !/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(target))
    throw new HttpError(400,'Choose a language and a shorter passage.');
  await rate(env,'translation:'+ (request.headers.get('CF-Connecting-IP') || 'local'),60,600000);
  return json({translations:await translate(env,phrases,target,'en')});
}

// Translate prose only. The source URLs, confidence scores, identifiers and controlled values
// must survive translation exactly as they came back from research.
export async function englishResearch(env: Env,data) {
  if (!data) return data;
  const slots=[];
  function add(obj,key) { if (typeof obj?.[key]==='string' && obj[key].trim()) slots.push([obj,key]); }
  for (const row of Array.isArray(data.routes)?data.routes:[]) { add(row,'title'); add(row,'reason'); }
  for (const [key,entry] of Object.entries(data.fields || {})) {
    if (['summary','eligibility','fees','timing'].includes(key)) add(entry,'value');
    add(entry,'reason');
  }
  for (const row of Array.isArray(data.steps)?data.steps:[]) for (const key of ['label','detail','reason']) add(row,key);
  const groups=new Map();
  for (const slot of slots) {
    const phrase=slot[0][slot[1]];
    let source=data.language || 'en';
    if (!env.GOOGLE_TRANSLATE_API_KEY && phrase.length>=28) {
      const [top,next]=francAll(phrase);
      if (next && top[1]-next[1]>0.12) source=top[0];
    }
    if (!env.GOOGLE_TRANSLATE_API_KEY && ['en','eng'].includes(source)) continue;
    const key=env.GOOGLE_TRANSLATE_API_KEY ? undefined : source;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(slot);
  }
  for (const [source,group] of groups) {
    for (let i=0;i<group.length;i+=32) {
      const batch=group.slice(i,i+32);
      const translated=await translate(env,batch.map(([obj,key])=>obj[key]),'en',source);
      batch.forEach(([obj,key],n)=>{obj[key]=translated[n];});
    }
  }
  return data;
}
