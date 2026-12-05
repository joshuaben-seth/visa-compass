import { type schemaMigrations } from '@db/migration-history.ts';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const migrationName = /^\d+_[a-z0-9_]+$/;

/** Legacy SQL remains the bootstrap because it also installs seeds, views and triggers. */
export async function migrationFiles(directory = 'migrations') {
  const legacy = (await readdir(directory))
    .filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  const files = await Promise.all(
    legacy.map(async (name) => ({
      name,
      sql: await readFile(join(directory, name), 'utf8'),
    })),
  );
  const generated = join(directory, 'generated');
  const journal = JSON.parse(
    await readFile(join(generated, 'meta/_journal.json'), 'utf8'),
  ) as {
    entries: { idx: number; tag: string }[];
  };
  if (journal.entries[0]?.tag !== '0000_baseline')
    throw new Error('The Drizzle baseline must be the first snapshot.');
  for (const entry of journal.entries.slice(1)) {
    if (!migrationName.test(entry.tag))
      throw new Error('Invalid generated migration name: ' + entry.tag);
    files.push({
      name: 'generated/' + entry.tag + '.sql',
      sql: await readFile(join(generated, entry.tag + '.sql'), 'utf8'),
    });
  }
  return files;
}

/** Split SQL without breaking trigger bodies, quoted values or comments. */
export function migrationStatements(sql: string) {
  const statements: string[] = [];
  let start = 0;
  let depth = 0;
  let trigger = false;
  let words: string[] = [];
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    if (char === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i + 2);
      i = end === -1 ? sql.length : end;
      continue;
    }
    if (char === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) throw new Error('Unterminated SQL comment.');
      i = end + 1;
      continue;
    }
    if (char === "'" || char === '"' || char === '`' || char === '[') {
      const close = char === '[' ? ']' : char;
      let closed = false;
      while (++i < sql.length) {
        if (sql[i] !== close) continue;
        if (sql[i + 1] === close) {
          i++;
          continue;
        }
        closed = true;
        break;
      }
      if (!closed) throw new Error('Unterminated SQL value or identifier.');
      continue;
    }
    if (/[a-z_]/i.test(char)) {
      let end = i + 1;
      while (end < sql.length && /[a-z0-9_]/i.test(sql[end])) end++;
      const word = sql.slice(i, end).toUpperCase();
      if (words.length < 3) words.push(word);
      if (word === 'TRIGGER' && words[0] === 'CREATE') trigger = true;
      if (trigger && (word === 'BEGIN' || word === 'CASE')) depth++;
      if (trigger && word === 'END') depth--;
      i = end - 1;
      continue;
    }
    if (char === ';' && depth === 0) {
      const statement = sql
        .slice(start, i)
        .replace(/--> statement-breakpoint/g, '')
        .trim();
      if (statement) statements.push(statement);
      start = i + 1;
      words = [];
      trigger = false;
    }
  }
  const remainder = sql
    .slice(start)
    .replace(/--> statement-breakpoint/g, '')
    .trim();
  if (remainder && remainder.replace(/--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\//g, '').trim())
    statements.push(remainder);
  return statements;
}

export async function prepareDatabase(database: D1Database) {
  await database
    .prepare('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)')
    .run();
  const installed = new Set(
    (
      await database
        .prepare('SELECT name FROM schema_migrations')
        .all<typeof schemaMigrations.$inferSelect>()
    ).results.map((row) => row.name),
  );
  for (const { name, sql } of await migrationFiles()) {
    if (installed.has(name)) continue;
    await database.batch([
      ...migrationStatements(sql).map((statement) => database.prepare(statement)),
      database.prepare('INSERT INTO schema_migrations VALUES (?)').bind(name),
    ]);
  }
}
