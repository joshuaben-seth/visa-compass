import { database } from '@db/client.ts';
import { policyAcceptances, users } from '@db/identity.ts';
import { currentVisaSources, visiblePathways } from '@db/views.ts';
import { createClient, type Client } from '@libsql/client';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { migrationFiles, migrationStatements } from './migrations.ts';
import { prepareLocal, startLocal } from './runtime.ts';

const normalize = (value: unknown) =>
  value == null
    ? null
    : String(value)
        .replace(/[\s`"()]/g, '')
        .toLowerCase();

const sorted = (values: unknown[]) =>
  values.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

async function schema(client: Client) {
  const { rows: tables } = await client.execute(
    "SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return Promise.all(
    tables.map(async (table) => {
      const name = String(table.name);
      const columns = (await client.execute(`PRAGMA table_info('${name}')`)).rows.map(
        (c) => ({
          name: c.name,
          type: c.type,
          notnull: c.pk ? 1 : c.notnull,
          pk: c.pk,
          default: normalize(c.dflt_value),
        }),
      );
      const foreignKeys = sorted(
        (await client.execute(`PRAGMA foreign_key_list('${name}')`)).rows.map((f) => ({
          table: f.table,
          from: f.from,
          to: f.to,
          onUpdate: f.on_update,
          onDelete: f.on_delete,
        })),
      );
      const indexes = [];
      for (const index of (await client.execute(`PRAGMA index_list('${name}')`)).rows) {
        if (index.origin === 'pk') continue;
        const definition = (
          await client.execute({
            sql: 'SELECT sql FROM sqlite_master WHERE name=?',
            args: [index.name],
          })
        ).rows[0]?.sql;
        const parts = (await client.execute(`PRAGMA index_xinfo('${index.name}')`)).rows
          .filter((r) => r.key === 1)
          .map((r) => ({ name: r.name, desc: r.desc, coll: r.coll }));
        indexes.push({
          unique: index.unique,
          parts,
          where: normalize(String(definition || '').split(/\bWHERE\b/i)[1]),
          expression: parts.some((p) => p.name === null) ? normalize(definition) : null,
        });
      }
      // Check names can differ; the constrained expressions must agree.
      const checks = [];
      const sql = String(table.sql);
      for (const match of sql.matchAll(/\bCHECK\s*\(/gi)) {
        let depth = 1;
        let end = match.index! + match[0].length;
        let quoted = false;
        let start = end;
        while (depth) {
          const char = sql[end++];
          if (char === "'") quoted = !quoted;
          if (!quoted) {
            if (char === '(') depth++;
            if (char === ')') depth--;
          }
        }
        checks.push(normalize(sql.slice(start, end - 1)));
      }
      return {
        name,
        columns,
        foreignKeys,
        indexes: sorted(indexes),
        checks: sorted(checks),
      };
    }),
  );
}

test('generated Drizzle baseline preserves every legacy table, default, key, index and check', async () => {
  const legacy = createClient({ url: ':memory:' });
  const generated = createClient({ url: ':memory:' });
  try {
    const migrations = await migrationFiles();
    for (const migration of migrations.filter(
      (file) => !file.name.startsWith('generated/'),
    )) {
      await legacy.executeMultiple(migration.sql);
    }
    await generated.executeMultiple(
      await readFile('migrations/generated/0000_baseline.sql', 'utf8'),
    );
    assert.deepEqual(await schema(generated), await schema(legacy));
    await legacy.execute(
      "UPDATE visa_providers SET enabled=1, ttl_days=9 WHERE id='sherpa'",
    );
    await generated.execute(
      "UPDATE visa_providers SET enabled=1, ttl_days=9 WHERE id='sherpa'",
    );
    for (const migration of migrations.filter((file) =>
      file.name.startsWith('generated/'),
    )) {
      await legacy.executeMultiple(migration.sql);
      await generated.executeMultiple(migration.sql);
    }
    assert.deepEqual(await schema(generated), await schema(legacy));
    const provider = await legacy.execute(
      "SELECT enabled,ttl_days,refresh_count,refresh_period,next_import_at FROM visa_providers WHERE id='sherpa'",
    );
    assert.deepEqual(
      { ...provider.rows[0] },
      {
        enabled: 1,
        ttl_days: 9,
        refresh_count: 1,
        refresh_period: 'day',
        next_import_at: 0,
      },
    );
  } finally {
    legacy.close();
    generated.close();
  }
});

test('migration discovery skips the baseline and reads subsequent generated migrations in journal order', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visa-migrations-'));
  try {
    await mkdir(join(directory, 'generated/meta'), { recursive: true });
    await writeFile(join(directory, '0001_legacy.sql'), 'SELECT 1;');
    await writeFile(
      join(directory, 'generated/meta/_journal.json'),
      JSON.stringify({
        entries: [
          { idx: 0, tag: '0000_baseline' },
          { idx: 1, tag: '0001_example' },
        ],
      }),
    );
    await writeFile(
      join(directory, 'generated/0001_example.sql'),
      'SELECT 2;\n--> statement-breakpoint\nSELECT 3;',
    );
    const files = await migrationFiles(directory);
    assert.deepEqual(
      files.map((f) => f.name),
      ['0001_legacy.sql', 'generated/0001_example.sql'],
    );
    assert.deepEqual(migrationStatements(files[1].sql), ['SELECT 2', 'SELECT 3']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('existing D1 migration history reruns safely and ORM models use defaults, conflicts, and views', async () => {
  const runtime = startLocal();
  try {
    const binding = await prepareLocal(runtime);
    const db = database(binding);
    const before = await binding
      .prepare('SELECT count(*) AS n FROM schema_migrations')
      .first();
    await db
      .insert(users)
      .values({ id: 'orm-test', email: 'orm@example.com', name: 'ORM test' });
    await db
      .insert(policyAcceptances)
      .values({ subject: 'user:orm-test', policy: 'terms', version: '1' })
      .onConflictDoNothing();
    await db
      .insert(policyAcceptances)
      .values({ subject: 'user:orm-test', policy: 'terms', version: '1' })
      .onConflictDoNothing();
    await prepareLocal(runtime);
    assert.deepEqual(
      await binding.prepare('SELECT count(*) AS n FROM schema_migrations').first(),
      before,
    );
    const member = await db.select().from(users).get();
    assert.ok(member);
    assert.equal(member.role, 'member');
    assert.match(member.createdAt, /^\d{4}-\d{2}-\d{2}T/);
    const acceptances = await db.select().from(policyAcceptances);
    assert.equal(acceptances.length, 1);
    assert.match(acceptances[0].acceptedAt, /^\d{4}-\d{2}-\d{2}T/);
    await db.select().from(currentVisaSources).limit(1);
    await db.select().from(visiblePathways).limit(1);
    assert.equal(
      (
        await binding
          .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='trigger'")
          .first<{ n: number }>()
      )?.n,
      13,
    );
  } finally {
    await runtime.dispose();
  }
});

test('migration parsing preserves generated boundaries, trigger bodies, quoted semicolons and line comments', () => {
  assert.deepEqual(
    migrationStatements(`-- bootstrap\nCREATE TABLE sample (id TEXT, value TEXT);--> statement-breakpoint
    CREATE TRIGGER sample_insert AFTER INSERT ON sample BEGIN
      UPDATE sample SET value=CASE WHEN NEW.value='a;b' THEN 'done' ELSE 'next' END;
      INSERT INTO sample VALUES ('quoted;id', 'a'';b');
    END;
    -- next statement
    SELECT 1;`),
    [
      '-- bootstrap\nCREATE TABLE sample (id TEXT, value TEXT)',
      `CREATE TRIGGER sample_insert AFTER INSERT ON sample BEGIN
      UPDATE sample SET value=CASE WHEN NEW.value='a;b' THEN 'done' ELSE 'next' END;
      INSERT INTO sample VALUES ('quoted;id', 'a'';b');
    END`,
      '-- next statement\n    SELECT 1',
    ],
  );
});
