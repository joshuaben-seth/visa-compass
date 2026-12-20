import { refreshVisaCatalogue } from '@/routes/api/providers/helpers/scheduled-catalogue.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareLocal, startLocal } from './runtime.ts';

test('the catalogue cron pauses with disabled providers and staff can publish and archive selected pending pathways', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const { origin } = await runtime.ready;
    await db.batch([
      db.prepare('UPDATE visa_providers SET enabled=0'),
      db.prepare(
        "UPDATE visa_providers SET active_run='expired-fixture' WHERE id='govuk'",
      ),
      db.prepare("INSERT INTO enabled_countries(code) VALUES ('CA')"),
      db.prepare(`
        UPDATE pathways SET imported=1,published=1
        WHERE id='canada-study'
      `),
      db.prepare(`
        INSERT INTO visa_sources(provider,run,external_id,pathway_id,payload,expires)
        VALUES ('govuk','expired-fixture','expired-record','canada-study','{"category":"Study"}','2000-01-01T00:00:00.000Z')
      `),
    ]);
    for (const id of ['selected-draft', 'unselected-draft']) {
      await db
        .prepare(
          `
          INSERT INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,imported)
          SELECT ?,country,country_code,?,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,1
          FROM pathways WHERE id='canada-study'
        `,
        )
        .bind(id, id)
        .run();
    }

    const ownerEmail = await db
      .prepare('SELECT email FROM backoffice_admins WHERE owner=1')
      .first<string>('email');
    assert.ok(ownerEmail);
    const token = 'bulk-pathway-test'.padEnd(43, 'a');
    await db.batch([
      db
        .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
        .bind('bulk-owner', ownerEmail, 'Bulk Owner'),
      db
        .prepare(
          'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
        )
        .bind(
          createHash('sha256').update(token).digest('base64url'),
          'bulk-owner',
          Date.now() + 3600000,
          ownerEmail,
        ),
    ]);
    const headers = {
      Cookie: 'vc_session=' + token,
      Origin: origin,
      'Content-Type': 'application/json',
    };
    const post = (path: string, body: unknown) =>
      runtime.dispatchFetch(origin + path, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    const snapshots = async () =>
      (await db.prepare('SELECT * FROM pathways WHERE imported=1 ORDER BY id').all())
        .results;
    const env = { DB: db } as unknown as Env;
    const before = await snapshots();
    await refreshVisaCatalogue(env);
    assert.deepEqual(await snapshots(), before);

    const policy = await post('/api/policies/accept.data', {
      accepted: { cookies: '1', terms: '1' },
    });
    assert.equal(policy.status, 200);
    const page = await runtime.dispatchFetch(
      origin + '/admin/pathways?status=pending',
      { headers },
    );
    assert.equal(page.status, 200);
    const markup = (await page.text()).replace(/<!--.*?-->/g, '');
    assert.match(markup, /The provider record expired/);
    assert.match(markup, /Select all matching pathways/);
    assert.match(markup, /Publish selected/);

    const publish = '/api/admin/pathways/publish';
    assert.equal((await post(publish, { ids: [] })).status, 400);
    const ids = ['canada-study', 'selected-draft'];
    const published = await post(publish + '.data', { ids });
    const publishResult = await published.text();
    assert.equal(published.status, 200, publishResult);
    assert.match(publishResult, /"published",2\b/);
    const visible = async () =>
      (
        await db
          .prepare('SELECT id FROM visible_pathways WHERE imported=1 ORDER BY id')
          .all<{ id: string }>()
      ).results.map(({ id }) => id);
    assert.deepEqual(await visible(), ids);
    const repeated = await post(publish, { ids });
    assert.deepEqual(await repeated.json(), { published: 0 });

    const archived = await post('/api/admin/pathways/archive.data', { ids });
    const archiveResult = await archived.text();
    assert.equal(archived.status, 200, archiveResult);
    assert.match(archiveResult, /"archived",2\b/);
    assert.deepEqual(await visible(), []);
    assert.equal(
      await db
        .prepare(
          'SELECT count(*) AS total FROM pathway_updates WHERE pathway_id IN (?,?)',
        )
        .bind(...ids)
        .first<number>('total'),
      2,
    );
    const restored = await post('/api/admin/pathways/restore', { ids });
    assert.deepEqual(await restored.json(), { restored: 2 });
    assert.deepEqual(await visible(), []);

    await db
      .prepare("UPDATE visa_providers SET enabled=1,next_import_at=? WHERE id='govuk'")
      .bind(Date.now() + 86400000)
      .run();
    await refreshVisaCatalogue(env);
    assert.equal(
      await db
        .prepare("SELECT published FROM pathways WHERE id='unselected-draft'")
        .first<number>('published'),
      1,
    );
    assert.deepEqual(await visible(), []);
  } finally {
    await runtime.dispose();
  }
});
