import {
  selectCatalogueSource,
  sourceHasChecklist,
  type CatalogueSource,
} from '@/routes/api/providers/helpers/catalogue-selection.ts';
import { govUkRoutes } from '@/routes/api/providers/helpers/visa-data-providers/gov-uk.ts';
import { immigrationRoute } from '@/routes/api/providers/helpers/visa-data-providers/immigration-ok.ts';
import { hasPreparationChecklist } from '@shared/preparation.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareTestCatalogue, startLocal } from './runtime.ts';

function guidance(): CatalogueSource {
  const [route] = govUkRoutes(
    {
      links: {
        children: [
          {
            title: 'Standard Visitor visa',
            base_path: '/standard-visitor',
            document_type: 'guide',
          },
        ],
      },
    },
    'Visit',
  );
  return {
    ...route,
    provider: 'govuk',
    version: 'guidance-version',
    checked: new Date().toISOString(),
    expires: new Date(Date.now() + 86400000).toISOString(),
    active: true,
  };
}

function checklist(): CatalogueSource {
  return {
    ...immigrationRoute(
      'GB',
      {
        id: 'visitor',
        name: 'Standard Visitor visa',
        category: 'visit',
        source: 'https://authority.example.test/visitor',
      },
      {
        documents: [
          {
            id: 'passport',
            name: 'Valid passport',
            detail: 'Use your current passport.',
          },
        ],
      },
    ),
    provider: 'immigrationok',
    version: 'checklist-version',
    checked: new Date().toISOString(),
    expires: new Date(Date.now() + 86400000).toISOString(),
    active: true,
  };
}

test('applicable substantive checklists outrank guidance and source choice is stable', () => {
  const guide = guidance();
  const complete = checklist();
  assert.equal(sourceHasChecklist(guide), false);
  assert.equal(sourceHasChecklist(complete), true);
  for (const sources of [
    [guide, complete],
    [complete, guide],
  ]) {
    assert.equal(selectCatalogueSource(sources, {})?.provider, 'immigrationok');
  }
  assert.equal(
    selectCatalogueSource(
      [guide, { ...complete, passports: ['NG'], residences: ['NG'] }],
      { passport: 'CA', residence: 'CA' },
    )?.provider,
    'govuk',
  );
  assert.equal(
    selectCatalogueSource([guide, { ...complete, active: false }], {})?.provider,
    'govuk',
  );
  const legacy = {
    ...guide,
    provider: 'sherpa',
    checklistAvailable: undefined,
    requirements: [
      {
        id: 'supporting-files',
        label: 'Your supporting documents',
        detail: 'Attach files.',
        document: true,
      },
    ],
  };
  assert.equal(sourceHasChecklist(legacy), false);
  assert.equal(hasPreparationChecklist({ requirements: [] }), false);
  assert.equal(sourceHasChecklist({ ...complete, requirements: [] }), false);
  const richer = { ...guide, provider: 'sherpa', timing: 'Two weeks' };
  assert.equal(selectCatalogueSource([guide, richer], {})?.provider, 'sherpa');
});

test('checklist-free preparation is blocked through the API and framework actions without losing saved work', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareTestCatalogue(runtime);
    const origin = (await runtime.ready).origin;
    const route = guidance();
    await db
      .prepare(
        "INSERT INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,published,imported) VALUES('checklist-gate','United Kingdom','GB',?,'Visit','','',?,?,'','','2026-12-05',1,1)",
      )
      .bind(route.title, JSON.stringify(route.requirements), route.source)
      .run();
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1,active_run='guidance-version',checked_at=? WHERE id='govuk'",
      )
      .bind(route.checked)
      .run();
    await db
      .prepare(
        "INSERT INTO visa_sources(provider,run,external_id,pathway_id,payload,expires) VALUES('govuk','guidance-version',?,'checklist-gate',?,?)",
      )
      .bind(route.external, JSON.stringify(route), route.expires)
      .run();
    const token = 'checklist-gate-test'.padEnd(43, 'a');
    await db
      .prepare(
        "INSERT INTO users(id,email,name) VALUES('checklist-member','checklist@example.test','Checklist Member')",
      )
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'checklist-member',
        Date.now() + 3600000,
        'checklist@example.test',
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
    for (const cookie of [
      headers.Cookie,
      'vc-visitor=00000000-0000-4000-8000-000000000005',
    ]) {
      const page = await runtime.dispatchFetch(origin + '/pathway/checklist-gate', {
        headers: { Cookie: cookie },
      });
      const html = await page.text();
      assert.match(html, /A preparation checklist is not available/);
      assert.doesNotMatch(html, />Prepare application</);
    }
    for (const path of ['/api/plans', '/api/plans.data']) {
      const response = await runtime.dispatchFetch(origin + path, {
        method: 'POST',
        headers,
        body: JSON.stringify({ pathwayId: 'checklist-gate' }),
      });
      assert.equal(response.status, 409, await response.text());
    }
    const submitted = await runtime.dispatchFetch(
      origin + '/pathway/checklist-gate.data',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: '',
      },
    );
    assert.equal(submitted.status, 409);
    assert.equal(
      await db
        .prepare("SELECT count(*) AS total FROM plans WHERE user_id='checklist-member'")
        .first<number>('total'),
      0,
    );

    const complete = checklist();
    complete.passports = ['NG'];
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1,active_run='checklist-version',checked_at=? WHERE id='immigrationok'",
      )
      .bind(complete.checked)
      .run();
    await db
      .prepare(
        "INSERT INTO visa_sources(provider,run,external_id,pathway_id,payload,expires) VALUES('immigrationok','checklist-version',?,'checklist-gate',?,?)",
      )
      .bind(complete.external, JSON.stringify(complete), complete.expires)
      .run();
    const available = await runtime.dispatchFetch(origin + '/pathway/checklist-gate', {
      headers,
    });
    assert.match(await available.text(), /Prepare application/);
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=0 WHERE id IN ('govuk','immigrationok')",
      )
      .run();
    const savedChecklist = await runtime.dispatchFetch(
      origin + '/pathway/checklist-gate',
      {
        headers,
      },
    );
    assert.match(await savedChecklist.text(), /Prepare application/);

    const noPassport = await runtime.dispatchFetch(origin + '/api/plans', {
      method: 'POST',
      headers,
      body: JSON.stringify({ pathwayId: 'checklist-gate' }),
    });
    assert.equal(noPassport.status, 400, await noPassport.text());
    const created = await runtime.dispatchFetch(origin + '/api/plans', {
      method: 'POST',
      headers,
      body: JSON.stringify({ pathwayId: 'checklist-gate', passport: 'NG' }),
    });
    assert.equal(created.status, 201, await created.clone().text());
    const plan = (await created.json()) as { id: string };
    const original = await db
      .prepare('SELECT snapshot FROM plans WHERE id=?')
      .bind(plan.id)
      .first<string>('snapshot');
    assert.ok(original);
    assert.match(original, /Valid passport/);
    await db.prepare("UPDATE visa_providers SET enabled=1 WHERE id='govuk'").run();
    await db
      .prepare("UPDATE pathways SET revision=revision+1 WHERE id='checklist-gate'")
      .run();
    const refresh = await runtime.dispatchFetch(
      origin + '/api/plans/' + plan.id + '/refresh',
      { method: 'POST', headers, body: '{}' },
    );
    assert.equal(refresh.status, 409, await refresh.text());
    assert.equal(
      await db
        .prepare('SELECT snapshot FROM plans WHERE id=?')
        .bind(plan.id)
        .first('snapshot'),
      original,
    );
  } finally {
    await runtime.dispose();
  }
});

test('configured free access counts distinct pathways and caps concurrent preparations', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareTestCatalogue(runtime);
    const origin = (await runtime.ready).origin;
    const token = 'pricing-access-test'.padEnd(43, 'a');
    const visitor = 'vc-visitor=00000000-0000-4000-8000-000000000099';
    await db
      .prepare(
        "INSERT INTO users(id,email,name) VALUES('pricing-member','pricing@example.test','Member')",
      )
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'pricing-member',
        Date.now() + 3600000,
        'pricing@example.test',
      )
      .run();
    const pathwayIds = ['pricing-first', 'pricing-second', 'pricing-third'];
    for (const id of pathwayIds) {
      await db
        .prepare(
          "INSERT INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,published) VALUES(?,'United Kingdom','GB',?,'Visit','','',?,'https://authority.example.test/visitor','','','2026-12-05',1)",
        )
        .bind(id, id, JSON.stringify(checklist().requirements))
        .run();
    }
    const post = (path: string, body: unknown, member = true) =>
      runtime.dispatchFetch(origin + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          Cookie: member ? visitor + '; vc_session=' + token : visitor,
        },
        body: JSON.stringify(body),
      });
    await post('/api/policies/accept', { accepted: { cookies: '1', terms: '1' } });
    await db.prepare('INSERT INTO access_settings VALUES(1,1,2)').run();

    assert.equal(
      (await post('/api/pathways/pricing-first/open', {}, false)).status,
      200,
    );
    assert.equal((await post('/api/pathways/pricing-first/open', {})).status, 200);
    assert.equal((await post('/api/pathways/pricing-second/open', {})).status, 402);
    const gated = await runtime.dispatchFetch(origin + '/pathway/pricing-second', {
      headers: { Cookie: visitor + '; vc_session=' + token },
    });
    assert.equal(gated.status, 402);
    assert.match(await gated.text(), /Explore more pathways/);

    await db.prepare('UPDATE access_settings SET pathway_limit=NULL').run();
    const starts = await Promise.all(
      pathwayIds.map((pathwayId) => post('/api/plans', { pathwayId })),
    );
    assert.deepEqual(starts.map((response) => response.status).sort(), [201, 201, 402]);
    for (const response of starts.filter((item) => item.ok)) {
      const plan = (await response.json()) as { id: string };
      const details = await runtime.dispatchFetch(origin + '/api/plans/' + plan.id, {
        headers: { Cookie: 'vc_session=' + token },
      });
      assert.equal(details.status, 200);
      assert.equal(((await details.json()) as { editable: boolean }).editable, true);
    }
  } finally {
    await runtime.dispose();
  }
});
