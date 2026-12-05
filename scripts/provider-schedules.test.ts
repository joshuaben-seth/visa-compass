import { beginImports } from '@/routes/api/providers/helpers/catalogue.ts';
import { createCatalogueProvider } from '@/routes/api/providers/helpers/visa-data-providers/index.ts';
import { ImmigrationOK } from '@/routes/api/providers/helpers/visa-data-providers/immigration-ok.ts';
import { Sherpa } from '@/routes/api/providers/helpers/visa-data-providers/sherpa.ts';
import { providerSettingsPayload } from '@/routes/api/providers/helpers/payloads.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareLocal, startLocal } from './runtime.ts';

test('provider schedules space daily and weekly imports, skip disabled providers and preserve active runs', async () => {
  const runtime = startLocal();
  const originalFetch = globalThis.fetch;
  try {
    const db = await prepareLocal(runtime);
    const env = {
      DB: db,
      DOCUMENTS: await runtime.getR2Bucket('DOCUMENTS'),
      IMMIGRATIONOK_API_KEY: 'fixture',
      SHERPA_API_KEY: 'fixture',
    } as unknown as Env;
    assert.ok(createCatalogueProvider('sherpa', env) instanceof Sherpa);
    assert.ok(createCatalogueProvider('immigrationok', env) instanceof ImmigrationOK);
    assert.throws(
      () => createCatalogueProvider('unknown', env),
      /Unknown catalogue provider/,
    );
    assert.throws(
      () => createCatalogueProvider('toString', env),
      /Unknown catalogue provider/,
    );
    const requests: string[] = [];
    let morePages = false;
    globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      requests.push(url.hostname);
      if (url.hostname === 'api.joinsherpa.io') {
        return Response.json({
          products: [],
          next: morePages ? '?page=2' : undefined,
        });
      }
      return Response.json({ destinations: ['CA'], pathways: [] });
    };
    const now = Date.now();
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1, refresh_count=4, refresh_period='day' WHERE id='sherpa'",
      )
      .run();
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1, refresh_count=3, refresh_period='week' WHERE id='immigrationok'",
      )
      .run();
    await beginImports(env, undefined, true, now);
    assert.equal(requests.filter((host) => host === 'api.joinsherpa.io').length, 1);
    assert.equal(
      await db
        .prepare("SELECT next_import_at FROM visa_providers WHERE id='sherpa'")
        .first<number>('next_import_at'),
      now + 21600000,
    );
    assert.equal(
      await db
        .prepare("SELECT next_import_at FROM visa_providers WHERE id='immigrationok'")
        .first<number>('next_import_at'),
      now + 201600000,
    );
    const completedRequests = requests.length;
    await beginImports(env, undefined, true, now + 300000);
    assert.equal(requests.length, completedRequests);
    // Exactly due, concurrent scheduler invocations must only claim one new run.
    await Promise.all([
      beginImports(env, undefined, true, now + 21600000),
      beginImports(env, undefined, true, now + 21600000),
    ]);
    assert.equal(requests.filter((host) => host === 'api.joinsherpa.io').length, 2);
    await db.prepare("UPDATE visa_providers SET enabled=0 WHERE id='sherpa'").run();
    const disabledRequests = requests.length;
    await beginImports(env, 'sherpa', true, now + 86400000);
    assert.equal(requests.length, disabledRequests);
    await db.prepare("UPDATE visa_providers SET enabled=1 WHERE id='sherpa'").run();
    // Manual refresh bypasses the due date and schedules the next interval.
    morePages = true;
    await beginImports(env, 'sherpa', false, now + 21600001);
    const active = await db
      .prepare("SELECT run_id,next_import_at FROM visa_providers WHERE id='sherpa'")
      .first<{ run_id: string; next_import_at: number }>();
    assert.ok(active?.run_id);
    assert.equal(active.next_import_at, now + 43200001);
    await db
      .prepare("UPDATE visa_providers SET lease_until=? WHERE id='sherpa'")
      .bind(Date.now() + 3600000)
      .run();
    await beginImports(env, 'sherpa', true, now + 86400000);
    assert.deepEqual(
      await db
        .prepare("SELECT run_id,next_import_at FROM visa_providers WHERE id='sherpa'")
        .first(),
      active,
    );
  } finally {
    globalThis.fetch = originalFetch;
    await runtime.dispose();
  }
});

test('provider settings validate frequencies and persist schedules through direct and fetcher requests', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    const owner = await db
      .prepare('SELECT email FROM backoffice_admins WHERE owner=1')
      .first<{ email: string }>();
    assert.ok(owner);
    const token = 'provider-schedule-check'.padEnd(43, 'a');
    await db
      .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
      .bind('schedule-owner', owner.email, 'Schedule Owner')
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'schedule-owner',
        Date.now() + 3600000,
        owner.email,
      )
      .run();
    const headers = {
      Cookie: 'vc_session=' + token,
      Origin: origin,
      'Content-Type': 'application/json',
    };
    await runtime.dispatchFetch(origin + '/api/policies/accept', {
      method: 'POST',
      headers,
      body: JSON.stringify({ accepted: { cookies: '1', terms: '1' } }),
    });
    const settings = {
      action: 'provider',
      id: 'sherpa',
      enabled: false,
      ttl_days: 7,
      purposes: ['Visit'],
      refresh_count: 3,
      refresh_period: 'week',
    };
    for (const count of [0, -1, 1.5, 289]) {
      assert.equal(
        providerSettingsPayload.safeParse({ ...settings, refresh_count: count })
          .success,
        false,
      );
      const response = await runtime.dispatchFetch(origin + '/api/admin/providers', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...settings, refresh_count: count }),
      });
      assert.equal(response.status, 400);
    }
    assert.equal(
      providerSettingsPayload.safeParse({ ...settings, refresh_period: 'month' })
        .success,
      false,
    );
    for (const purposes of [['Work'], ['Digital nomad'], []]) {
      const response = await runtime.dispatchFetch(
        origin + '/api/admin/providers.data',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...settings, enabled: true, purposes }),
        },
      );
      assert.equal(response.status, 400);
    }
    for (const suffix of ['', '.data']) {
      const response = await runtime.dispatchFetch(
        origin + '/api/admin/providers' + suffix,
        { method: 'POST', headers, body: JSON.stringify(settings) },
      );
      assert.equal(response.status, 200, await response.text());
      const saved = await db
        .prepare(
          "SELECT refresh_count,refresh_period,next_import_at FROM visa_providers WHERE id='sherpa'",
        )
        .first<{
          refresh_count: number;
          refresh_period: string;
          next_import_at: number;
        }>();
      assert.equal(saved?.refresh_count, 3);
      assert.equal(saved.refresh_period, 'week');
      assert.ok(saved.next_import_at > Date.now() + 201000000);
    }
    // Saving an enabled provider's settings must not silently start an import.
    await db.prepare("UPDATE visa_providers SET enabled=1 WHERE id='sherpa'").run();
    const response = await runtime.dispatchFetch(origin + '/api/admin/providers.data', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...settings,
        enabled: true,
        refresh_count: 4,
        refresh_period: 'day',
      }),
    });
    assert.equal(response.status, 200);
    const saved = await db
      .prepare(
        "SELECT run_id,next_import_at,last_error FROM visa_providers WHERE id='sherpa'",
      )
      .first<{
        run_id: string | null;
        next_import_at: number;
        last_error: string | null;
      }>();
    assert.equal(saved?.run_id, null);
    assert.equal(saved.last_error, null);
    assert.ok(saved.next_import_at > Date.now() + 21500000);
    const page = await runtime.dispatchFetch(origin + '/admin/providers', { headers });
    assert.equal(page.status, 200);
    assert.match((await page.text()).replace(/<!--.*?-->/g, ''), /4 refreshes per day/);
    const sync = await runtime.dispatchFetch(origin + '/api/admin/providers.data', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'sync', id: 'sherpa' }),
    });
    assert.equal(sync.status, 200);
    const queued = await db
      .prepare("SELECT id, trigger FROM catalogue_runs WHERE provider='sherpa'")
      .first<{ id: string; trigger: string }>();
    assert.equal(queued?.trigger, 'manual');
    const historyUrl = origin + '/api/admin/providers/runs';
    assert.equal((await runtime.dispatchFetch(historyUrl)).status, 401);
    const history = await runtime.dispatchFetch(historyUrl + '?provider=sherpa', {
      headers,
    });
    assert.equal(history.status, 200);
    assert.match(await history.text(), new RegExp(queued?.id ?? 'missing-run'));
    const details = await runtime.dispatchFetch(
      origin + '/admin/catalogue-runs/' + queued?.id,
      { headers },
    );
    assert.equal(details.status, 200);
    assert.match(await details.text(), /Sherpa.*catalogue run/);
    assert.equal(
      (await runtime.dispatchFetch(historyUrl + '/unknown-id', { headers })).status,
      404,
    );
  } finally {
    await runtime.dispose();
  }
});
