import settings from '@config';
import { spawnSync } from 'node:child_process';
import { migrationFiles } from './migrations.ts';

const token = process.env.CLOUDFLARE_API_TOKEN;

if (!token)
  throw new Error(
    'Set CLOUDFLARE_API_TOKEN to apply migrations and deploy the Worker.',
  );

const endpoint =
  'https://api.cloudflare.com/client/v4/accounts/' +
  settings.accountId +
  '/d1/database/' +
  settings.databaseId +
  '/query';

async function query(sql: string) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql }),
    signal: AbortSignal.timeout(30000),
  });
  const body = (await response.json()) as {
    success: boolean;
    result: { results: { name: string }[] }[];
    errors: unknown;
  };
  if (!response.ok || !body.success)
    throw new Error('Database migration failed: ' + JSON.stringify(body.errors));
  return body.result;
}

await query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)');

const [installed] = await query('SELECT name FROM schema_migrations');

const seen = new Set(installed.results.map((row) => row.name));

for (const { name, sql } of await migrationFiles()) {
  if (seen.has(name)) continue;
  await query(
    sql + "\nINSERT OR IGNORE INTO schema_migrations VALUES ('" + name + "');",
  );
}

const deployment = spawnSync('pnpm', ['exec', 'wrangler', 'deploy'], {
  stdio: 'inherit',
});

if (deployment.status !== 0) throw new Error('Wrangler deployment failed.');

const health = await fetch(settings.origin + '/api/health', {
  signal: AbortSignal.timeout(15000),
});

if (!health.ok || !((await health.json()) as { ok: boolean }).ok)
  throw new Error('Deployment completed, but the health check failed.');

console.log(settings.origin);
