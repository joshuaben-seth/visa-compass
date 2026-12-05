import {enrichPathway} from './visa-catalogue.ts';
import type { Env } from './env.ts';
import type { DirectoryAdminRow, Member } from './types.ts';
declare const caches: {readonly default: Cache};
import {storePathwayImage} from './pathway-images.ts';
import { checklistTag } from './document-tags.ts';
import { factGroups } from './pathway-facts.ts';
import countryCatalog from './countries.json' with { type: 'json' };
import { body, first, HttpError, json, matchesETag, rows, text, write } from './http.ts';

import {passportCountries} from './passport-countries.ts';

function listedPassports(value: unknown) {
  const codes = passportCountries(value);
  if (!codes) throw new HttpError(400,'Choose listed passport countries.');
  return codes;
}

const categories = ['Study', 'Work', 'Visit', 'Residency', 'Citizenship'];
export function unpack(row) {
  const { import_version, research_evidence, ai_enabled, ai_checked_at, ai_validated_at, ai_validated_revision, ai_status, ...pathway } = row;
  return { ...pathway, passport_countries:JSON.parse(row.passport_countries || '[]'), facts: JSON.parse(row.facts || '{}'), published: Boolean(row.published), requirements: JSON.parse(row.requirements) };
}

export async function directory(request: Request,env: Env,ctx: ExecutionContext) {
  const versionQuery = env.DB.prepare(`SELECT token || '.' || date('now') || '.' || coalesce((SELECT min(expires) FROM current_visa_sources),'') AS token FROM directory_version WHERE id=1`);
  const version = await versionQuery.first('token');
  const headers = {ETag:'"cards2.' + version + '"','Cache-Control':'private, no-cache'};
  if (matchesETag(request, headers.ETag)) return new Response(null,{status:304,headers});

  const cacheKey = token => new URL('/api/pathways?cards=v2.'+token,new URL(request.url).origin);
  const cached = await caches.default.match(cacheKey(version)).catch(()=>undefined);
  if (cached) return new Response(cached.body,{headers:{...headers,'Content-Type':'application/json'}});

  // Read the revision and cards in one snapshot if a publication races a cache miss.
  const [state,cards] = await env.DB.batch<Record<string,unknown>>([versionQuery,env.DB.prepare(
    `SELECT p.id,coalesce(json_extract(chosen.payload,'$.title'),p.title) title,p.country,p.country_code,p.category,
     coalesce(json_extract(chosen.payload,'$.summary'),p.summary) summary,p.image_id,
     CASE WHEN p.imported=0 OR p.editor_override THEN p.passport_countries WHEN EXISTS (SELECT 1 FROM current_visa_sources s WHERE s.pathway_id=p.id AND json_array_length(s.payload,'$.passports')=0) THEN '[]'
     ELSE (SELECT json_group_array(DISTINCT j.value) FROM current_visa_sources s,json_each(s.payload,'$.passports') j WHERE s.pathway_id=p.id) END passport_countries
     FROM visible_pathways p LEFT JOIN visa_sources chosen ON chosen.rowid=CASE WHEN p.imported AND p.editor_override=0 THEN
       (SELECT s.rowid FROM visa_sources s JOIN current_visa_sources c USING(provider,run,external_id) WHERE s.pathway_id=p.id ORDER BY c.enabled DESC,s.provider,s.external_id LIMIT 1) END ORDER BY country,title`
  )]);
  const {token} = state.results[0] as {token:string};
  const response = Response.json(cards.results.map(row => ({...row,passport_countries:JSON.parse(String(row.passport_countries))})),{headers:{'Cache-Control':'public, max-age=86400'}});
  ctx.waitUntil(caches.default.put(cacheKey(token),response.clone()));
  response.headers.set('Cache-Control',headers['Cache-Control']);
  response.headers.set('ETag','"cards2.'+token+'"');
  return response;
}

function checkedSource(value) {
  const source = text(value, 600, 'Official source');
  try {
    const url = new URL(source);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    // Invalid URL.
  }
  throw new HttpError(400, 'Enter an HTTPS link to the official source.');
}

function validateFacts(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400,'Invalid pathway details.');
  const facts = {};
  for (const [, fields] of factGroups) for (const [key,label,type] of fields) {
    const value = input[key];
    if (value == null || value === '') continue;
    if (Array.isArray(type) || type === 'currency') {
      const options = type === 'currency' ? Intl.supportedValuesOf('currency') : type;
      if (!options.includes(value)) throw new HttpError(400,'Choose a listed value for ' + label + '.');
      facts[key] = value;
    } else {
      if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(String(value)) || (type === 'integer' && !Number.isInteger(Number(value))))
        throw new HttpError(400,'Enter a valid number for ' + label + '.');
      facts[key] = Number(value);
    }
  }
  for (const prefix of ['fee','funds']) {
    if ((facts[prefix+'_amount'] != null) !== Boolean(facts[prefix+'_currency']))
      throw new HttpError(400,'Enter both the amount and currency for ' + prefix + '.');
  }
  for (const prefix of ['age','processing']) {
    if (facts[prefix+'_min'] > facts[prefix+'_max']) throw new HttpError(400,'The upper limit must be at least the lower limit.');
  }
  return facts;
}

export async function backoffice(request: Request, env: Env, path: string, method: string, user: Member) {
  if (user?.role !== 'admin') throw new HttpError(user ? 403 : 401, 'Backoffice access requires an administrator account.');
  const match = path.match(/^\/api\/admin\/pathways\/([a-z0-9-]{3,70})$/);
  if (method === 'GET') {
    const fullRecord = row => ({...unpack(row),research:JSON.parse(row.research_evidence || 'null')});
    if (match) {
      const row = await first(env.DB,'SELECT * FROM pathways WHERE id=?',match[1]);
      if (!row) throw new HttpError(404,'Pathway unavailable.');
      return json(row.imported?await enrichPathway(env,fullRecord(row)):fullRecord(row));
    }
    if (path === '/api/admin/pathways') {
      if (new URL(request.url).searchParams.get('view') === 'list') {
        const items=await rows<Omit<DirectoryAdminRow,'facts'> & {facts:string}>(env.DB,'SELECT id,title,country_code,country,category,published,archived,facts FROM pathways ORDER BY country,title');
        return json(items.map(p=>({...p,facts:JSON.parse(p.facts || '{}')})));
      }
      return json((await rows(env.DB,'SELECT * FROM pathways ORDER BY country,title')).map(fullRecord));
    }
  }
  const operation = path.match(/^\/api\/admin\/pathways\/([a-z0-9-]{3,70})\/(archive|restore|human-review)$/);
  if (operation && method === 'POST') {
    const [, id, action] = operation;
    if (action === 'human-review') {
      const result = await write(env.DB, "UPDATE pathways SET reviewed_on=date('now') WHERE id=? AND archived=0", id);
      if (!result.meta.changes) throw new HttpError(404, 'Pathway not found.');
    } else {
      const archived = action === 'archive' ? 1 : 0;
      const record = await first(env.DB, 'SELECT published,archived,revision FROM pathways WHERE id=?', id);
      if (!record || record.archived === archived) throw new HttpError(409, 'The archive status already changed.');
      const messages = [];
      if (record.published) messages.push(env.DB.prepare(`INSERT INTO pathway_updates (id,pathway_id,revision,note)
        SELECT ?, id, revision+1, ? FROM pathways WHERE id=? AND revision=?`)
        .bind(crypto.randomUUID(), 'This pathway was removed from the directory. Check the official source before using your saved checklist.', id, record.revision));
      messages.push(env.DB.prepare('UPDATE pathways SET archived=?,published=0,revision=revision+1 WHERE id=? AND revision=?')
        .bind(archived, id, record.revision));
      const result = await env.DB.batch(messages);
      if (!result.at(-1).meta.changes) throw new HttpError(409, 'The pathway changed. Reload it and try again.');
    }
    return json({ success: true });
  }
  const creating = path === '/api/admin/pathways' && method === 'POST';
  if (!creating && !(match && method === 'PUT')) throw new HttpError(404, 'Backoffice route not found.');
  const input = await body(request,850_000);
  const title = text(input.title,100,'Pathway title');
  const stem = title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,58).replace(/^-|-$/g,'');
  const generated = creating && input.id == null;
  const base = stem.length >= 3 ? stem : 'pathway' + (stem ? '-' + stem : '');
  let id = creating ? (generated ? base : text(input.id,70,'Slug')) : match[1];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length < 3) {
    throw new HttpError(400, 'Use at least 3 lower-case letters or digits separated by hyphens for the slug.');
  }
  const old = generated ? null : await first(env.DB, 'SELECT published, revision, archived, facts, image_id, passport_countries, requirements FROM pathways WHERE id = ?', id);
  if (creating && old) throw new HttpError(409, 'That pathway slug is already in use.');
  if (!creating && !old) throw new HttpError(404, 'Pathway not found.');
  if (old?.archived) throw new HttpError(409, 'Restore the archived pathway before editing.');
  if (old && input.revision !== old.revision) throw new HttpError(409, 'This pathway has changed. Reload it before saving.');
  if (!categories.includes(input.category)) throw new HttpError(400, 'Choose a pathway category.');
  const countryCode = text(input.country_code, 2, 'Country code').toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) throw new HttpError(400, 'Use a two-letter country code.');
  const country = countryCatalog.find(country => country.code === countryCode) ||
    await first(env.DB, 'SELECT name FROM countries WHERE code=?', countryCode);
  if (!country) throw new HttpError(400, 'Choose a country from the list.');
  if (!Array.isArray(input.requirements) || (input.published === true && !input.requirements.length) || input.requirements.length > 15) {
    throw new HttpError(400, 'Add between 1 and 15 checklist items.');
  }
  const eligible = listedPassports(input.passport_countries === undefined ? JSON.parse(old?.passport_countries || '[]') : input.passport_countries);
  const previousSteps = JSON.parse(old?.requirements || '[]');
  const requirements = input.requirements.map(item => {
    const id = text(item?.id, 50, 'Checklist item ID');
    if (!/^[a-z0-9-]+$/.test(id)) throw new HttpError(400, 'Checklist IDs can use lower-case letters, digits, and hyphens.');
    const previous = previousSteps.find(step => step.id === id);
    const scope = listedPassports(item.passport_countries === undefined ? previous?.passport_countries || [] : item.passport_countries);
    if (eligible.length && scope.some(code => !eligible.includes(code))) throw new HttpError(400,'Step passport countries must be eligible for the pathway.');
    return { id, passport_countries:scope, label: text(item.label, 100, 'Checklist label'), detail: text(item.detail, 500, 'Checklist guidance'), documentTag: checklistTag(item), document: item.document === true };
  });
  if (new Set(requirements.map(item => item.id)).size !== requirements.length) throw new HttpError(400, 'Checklist item IDs must be unique.');
  const published = input.published === true ? 1 : 0;
  const reviewed = text(input.reviewed_on, 10, 'Source review date');
  const parsed = new Date(reviewed);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewed) || Number.isNaN(parsed.valueOf()) ||
      parsed.toISOString().slice(0, 10) !== reviewed || parsed > new Date()) throw new HttpError(400, 'Enter a valid source review date.');
  const values = [
    country.name, countryCode, title, input.category,
    text(input.summary, 400, 'Summary'), text(input.eligibility, 1200, 'Eligibility'), JSON.stringify(requirements),
    checkedSource(input.source), text(input.fees ?? '', 300, 'Fee notes', false), text(input.timing ?? '', 300, 'Processing time', false), published, reviewed, 0, JSON.stringify(validateFacts(input.facts ?? JSON.parse(old?.facts || '{}')))
  ];
  let imageId = old?.image_id ?? null;
  const images = [];
  if (input.card_image != null) {
    const encoded = input.card_image;
    if (typeof encoded !== 'string' || encoded.length > 680000) throw new HttpError(400,'Choose a smaller card image.');
    let bytes;
    try { bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)); }
    catch { throw new HttpError(400,'Invalid card image.'); }
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
      throw new HttpError(400,'Choose a valid JPEG card image.');
    imageId = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), n => n.toString(16).padStart(2,'0')).join('');
    await storePathwayImage(env,imageId,bytes);
    images.push(env.DB.prepare("INSERT OR IGNORE INTO pathway_images(id,content) VALUES (?,X'')").bind(imageId));
  }
  values.push(imageId,JSON.stringify(eligible));
  if (creating) {
    let research = null;
    if (input.research) {
      const model=text(input.research.model,180,'Research model');
      const proofs={};
      for (const [key,p] of Object.entries<{source:string;original?:string;reason:string;confidence:number}>(input.research.proofs || {})) {
        if (!/^[a-zA-Z0-9_-]{1,50}$/.test(key) || !Number.isInteger(p?.confidence) || p.confidence<1 || p.confidence>100) throw new HttpError(400,'Invalid research evidence.');
        proofs[key]={source:checkedSource(p.source),confidence:p.confidence,reason:text(p.reason,400,'Evidence'),
          original:text(String(p.original ?? ''),1500,'Original value',false)};
      }
      research=JSON.stringify({model,proofs});
    }
    const insert = async slug => (await env.DB.batch([...images, env.DB.prepare(`INSERT INTO pathways
      (country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,published,reviewed_on,ai_enabled,facts,image_id,passport_countries,research_evidence,id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(...values,research,slug)])).at(-1);
    let result = await insert(id);
    while (generated && !result.meta.changes) {
      id = base + '-' + crypto.randomUUID().slice(0,8);
      result = await insert(id);
    }
    if (!result.meta.changes) throw new HttpError(409, 'That pathway slug is already in use.');
    return json({ id }, 201);
  }
  const note = text(input.note ?? '', 500, 'Update note', Boolean(old.published || published));
  const statements = [...images];
  if (note && (old.published || published)) {
    statements.push(env.DB.prepare(`INSERT INTO pathway_updates (id,pathway_id,revision,note)
      SELECT ?, id, revision + 1, ? FROM pathways WHERE id = ? AND revision = ?`).bind(crypto.randomUUID(), note, id, old.revision));
  }
  statements.push(env.DB.prepare(`UPDATE pathways SET country=?,country_code=?,title=?,category=?,summary=?,eligibility=?,
    requirements=?,source=?,fees=?,timing=?,published=?,reviewed_on=?,ai_enabled=?,facts=?,image_id=?,passport_countries=?,editor_override=imported,revision=revision+1 WHERE id=? AND revision=?`)
    .bind(...values, id, old.revision));
  const results = await env.DB.batch(statements);
  if (!results.at(-1).meta.changes) throw new HttpError(409, 'This pathway has changed. Reload it before saving.');
  return json({ id });
}
