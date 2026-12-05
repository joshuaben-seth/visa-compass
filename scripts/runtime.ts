import { readdir, readFile } from 'node:fs/promises';
import {resolve} from 'node:path';
import { Miniflare } from 'miniflare';
import config from '../cloudflare.deploy.json' with { type: 'json' };

export async function migrationFiles() {
  const names = (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort();
  return Promise.all(names.map(async name => ({ name, sql: await readFile('migrations/' + name, 'utf8') })));
}

export async function prepareLocal(runtime: Miniflare) {
  const database = await runtime.getD1Database('DB');
  await database.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)').run();
  const installed = new Set((await database.prepare('SELECT name FROM schema_migrations').all()).results.map(row => row.name));
  for (const { name, sql } of await migrationFiles()) {
    if (installed.has(name)) continue;
    // D1 exec treats each newline as a separate statement.
    const statements = sql.split(/;\s*(?:\n|$)/).map(statement => statement.trim().replace(/\n\s*/g, ' ')).filter(Boolean);
    await database.batch([
      ...statements.map(statement => database.prepare(statement)),
      database.prepare('INSERT INTO schema_migrations VALUES (?)').bind(name)
    ]);
  }
  return database;
}

export function startLocal({ port = 0, persist = false, bindings = {}, outboundService }: {port?:number; persist?:boolean|string; bindings?:Record<string,string>;outboundService?:import('miniflare').MiniflareOptions['outboundService']} = {}) {
  const stateDir = typeof persist === 'string' ? persist : '.local';
  return new Miniflare({
    assets:{directory:resolve('dist/static'),routerConfig:{has_user_worker:true}},
    host: '127.0.0.1', port, modules: true, scriptPath: 'dist/worker.js',
    modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
    compatibilityDate: config.compatibilityDate,
    d1Databases: { DB: config.databaseId },
    r2Buckets: { DOCUMENTS: config.bucket },
    durableObjects: {
      RESEARCH_JOBS: { className: 'ResearchJob', useSQLite: true },
      ACTION_LIMITS: { className: 'ActionLimits', useSQLite: true },
      VALIDATION_QUEUE: { className: 'WeeklyValidation', useSQLite: true }
    },
    d1Persist: persist ? stateDir + '/d1' : undefined,
    r2Persist: persist ? stateDir + '/r2' : undefined,
    durableObjectsPersist: persist ? stateDir + '/objects' : undefined,
    bindings, outboundService
  });
}
