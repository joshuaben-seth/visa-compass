import { readFile } from 'node:fs/promises';
import { firstDeployMigration, settings, workerMetadata } from './metadata.ts';

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error('Set CLOUDFLARE_API_TOKEN to a token with D1 Write and Workers Scripts Write access.');
const {manifest,assetFiles,headerRules} = await import('./build.ts');
const base = 'https://api.cloudflare.com/client/v4/accounts/' + settings.accountId;
const worker = '/workers/scripts/' + settings.name;
const db = '/d1/database/' + settings.databaseId + '/query';

async function request(path, method = 'GET', payload?: unknown, bearer = token) {
  const headers = { Authorization: 'Bearer ' + bearer };
  if (payload && !(payload instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(payload);
  }
  const response = await fetch(base + path, { method, headers, body: payload as BodyInit, signal: AbortSignal.timeout(30_000) });
  const result = await response.json() as {success:boolean;errors:unknown;result:any};
  if (!response.ok || result.success !== true) {
    throw new Error(method + ' ' + path + ' failed (' + response.status + '): ' + JSON.stringify(result.errors));
  }
  return result.result;
}

async function uploadAssets() {
  const session = await request(worker+'/assets-upload-session','POST',{manifest});
  let completion = session.buckets.length ? null : session.jwt;
  for (const bucket of session.buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const {filename,type} = assetFiles.get(hash);
      const bytes = await readFile(filename);
      form.set(hash,new Blob([bytes.toString('base64')],{type}),hash);
    }
    const uploaded = await request('/workers/assets/upload?base64=true','POST',form,session.jwt);
    if (uploaded?.jwt) completion = uploaded.jwt;
  }
  if (!completion) throw new Error('Cloudflare did not confirm the static asset upload.');
  return completion;
}

const assets = {jwt:await uploadAssets(),config:{_headers:headerRules,not_found_handling:'none'}};
const migrationNames = (await (await import('node:fs/promises')).readdir('migrations')).filter(name => name.endsWith('.sql')).sort();
await request(db, 'POST', { sql: 'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)' });
const [installed] = await request(db, 'POST', { sql: 'SELECT name FROM schema_migrations' });
const seen = new Set(installed.results.map(row => row.name));
for (const name of migrationNames) {
  if (seen.has(name)) continue;
  if (!/^\d+_[a-z0-9_]+\.sql$/.test(name)) throw new Error('Invalid migration name: ' + name);
  const sql = await readFile('migrations/' + name, 'utf8');
  await request(db, 'POST', { sql: sql + "\nINSERT OR IGNORE INTO schema_migrations VALUES ('" + name + "');" });
}
const scripts = await request('/workers/scripts');
const previous = scripts.find(script => script.id === settings.name);
const tag=previous?.migration_tag;
if (tag && !['v1','v2'].includes(tag)) throw new Error('Unexpected Durable Object migration tag.');
const metadata=tag==='v2' ? workerMetadata : {...workerMetadata,migrations:{
  ...(tag ? {old_tag:tag} : {}),new_tag:'v2',
  steps:[...(tag ? [] : firstDeployMigration.steps),{new_sqlite_classes:['ResearchJob']}]
}};
const form = new FormData();
form.set('metadata', new Blob([JSON.stringify({...metadata,assets})], { type: 'application/json' }));
form.set('worker.js', new Blob([await readFile('dist/worker.js')], { type: 'application/javascript+module' }), 'worker.js');
await request(worker, 'PUT', form);
if (!previous) await request(worker + '/subdomain', 'POST', { enabled: true, previews_enabled: false });
await request(worker + '/schedules', 'PUT', [{ cron: settings.cleanupCron }, { cron: settings.billingCron }]);
const health = await fetch(settings.origin + '/api/health', { signal: AbortSignal.timeout(15_000) });
if (!health.ok || !((await health.json()) as {ok:boolean}).ok) throw new Error('Deployment was uploaded, but the health check failed.');
console.log(settings.origin);
