import config from '@config';
import { Miniflare } from 'miniflare';
import { resolve } from 'node:path';
import { prepareDatabase } from './migrations.ts';

export { migrationFiles } from './migrations.ts';

export async function prepareLocal(runtime: Miniflare) {
  const database = await runtime.getD1Database('DB');
  await prepareDatabase(database);
  return database;
}

export async function prepareTestCatalogue(runtime: Miniflare) {
  const db = await prepareLocal(runtime);
  const { default: countries } = await import('@shared/countries.json', {
    with: { type: 'json' },
  });
  await db
    .prepare('INSERT INTO enabled_countries(code) SELECT value FROM json_each(?)')
    .bind(JSON.stringify(countries.map((country) => country.code)))
    .run();
  return db;
}

export function startLocal({
  port = 0,
  persist = false,
  bindings = {},
  outboundService,
}: {
  port?: number;
  persist?: boolean | string;
  bindings?: Record<string, string>;
  outboundService?: import('miniflare').MiniflareOptions['outboundService'];
} = {}) {
  const stateDir = typeof persist === 'string' ? persist : '.local';
  return new Miniflare({
    assets: {
      directory: resolve('dist/static'),
      routerConfig: { has_user_worker: true },
    },
    host: '127.0.0.1',
    port,
    modules: [{ type: 'ESModule', path: resolve('dist/worker.js') }],
    modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
    compatibilityDate: config.compatibilityDate,
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: { DB: config.databaseId },
    r2Buckets: { DOCUMENTS: config.bucket },
    durableObjects: {
      RESEARCH_JOBS: { className: 'ResearchJob', useSQLite: true },
      ACTION_LIMITS: { className: 'ActionLimits', useSQLite: true },
      VALIDATION_QUEUE: { className: 'WeeklyValidation', useSQLite: true },
    },
    d1Persist: persist ? stateDir + '/d1' : undefined,
    r2Persist: persist ? stateDir + '/r2' : undefined,
    durableObjectsPersist: persist ? stateDir + '/objects' : undefined,
    bindings,
    outboundService,
  });
}
