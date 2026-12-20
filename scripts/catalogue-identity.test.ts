import {
  catalogueIdentity,
  type CataloguePathway,
} from '@/routes/api/providers/helpers/catalogue-identity.ts';
import { govUkRoutes } from '@/routes/api/providers/helpers/visa-data-providers/gov-uk.ts';
import type { VisaRecord } from '@shared/domain.ts';
import { beginImports } from '@/routes/api/providers/helpers/catalogue.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareTestCatalogue, startLocal } from './runtime.ts';

function record(overrides: Partial<VisaRecord> = {}): VisaRecord {
  const [route] = govUkRoutes(
    {
      links: {
        children: [
          {
            title: 'Skilled Worker visa',
            base_path: '/skilled-worker-visa',
            document_type: 'guide',
          },
        ],
      },
    },
    'Work',
  );
  return { ...route, ...overrides };
}

function pathway(overrides: Partial<CataloguePathway> = {}): CataloguePathway {
  return {
    id: 'existing-skilled-worker',
    country_code: 'GB',
    category: 'Work',
    title: 'Skilled Worker visa',
    source: 'https://www.gov.uk/skilled-worker-visa',
    imported: 1,
    ...overrides,
  };
}

test('different supplier names, IDs and URLs resolve to one distinctive programme', async () => {
  const incoming = record({
    title: 'Apply for a UK Skilled Worker permit',
    identity: 'supplier-1234',
    external: 'another-id',
    source: 'https://another.example.test/uk/work',
  });
  assert.deepEqual(await catalogueIdentity(incoming, new Map(), [pathway()]), {
    id: 'existing-skilled-worker',
    ambiguous: false,
  });
  const first = await catalogueIdentity(record(), new Map(), []);
  const second = await catalogueIdentity(incoming, new Map(), []);
  assert.equal(first.id, second.id);
});

test('uncertain names, acronyms, shared pages and conflicting candidates require mapping', async () => {
  for (const incoming of [
    record({ title: 'Senior Skilled Worker visa', source: 'https://different.test/' }),
    record({ category: 'Residency' }),
    record({ title: 'Completely different programme' }),
  ]) {
    assert.equal(
      (await catalogueIdentity(incoming, new Map(), [pathway()])).ambiguous,
      true,
    );
  }
  assert.equal(
    (
      await catalogueIdentity(
        record({
          title: 'DTV',
          country: 'TH',
          name: 'Thailand',
          source: 'https://different.test/',
        }),
        new Map(),
        [pathway({ country_code: 'TH', title: 'Destination Thailand Visa' })],
      )
    ).ambiguous,
    true,
  );
  assert.equal(
    (
      await catalogueIdentity(record(), new Map(), [
        pathway(),
        pathway({ id: 'second-skilled-worker' }),
      ])
    ).ambiguous,
    true,
  );
});

test('distinct countries and programmes stay separate and explicit mappings take precedence', async () => {
  const incoming = record({
    country: 'CA',
    name: 'Canada',
    source: 'https://canada.test/',
  });
  const separate = await catalogueIdentity(incoming, new Map(), [pathway()]);
  assert.equal(separate.ambiguous, false);
  assert.notEqual(separate.id, 'existing-skilled-worker');
  assert.equal(
    (
      await catalogueIdentity(
        record({
          title: 'Student visa',
          source: 'https://different.test/student',
        }),
        new Map(),
        [pathway()],
      )
    ).ambiguous,
    false,
  );
  assert.deepEqual(
    await catalogueIdentity(
      record(),
      new Map([[record().external, 'staff-selected']]),
      [pathway()],
    ),
    { id: 'staff-selected', ambiguous: false },
  );
});

test('resolved supplier records survive renames and generic titles are not automatically merged', async () => {
  assert.deepEqual(
    await catalogueIdentity(
      record({
        title: 'New supplier label',
        source: 'https://new.test/',
      }),
      new Map(),
      [pathway()],
      'existing-skilled-worker',
    ),
    {
      id: 'existing-skilled-worker',
      ambiguous: false,
    },
  );
  const generic = await catalogueIdentity(
    record({
      title: 'Work visa',
      source: 'https://different.test/',
    }),
    new Map(),
    [pathway({ title: 'Work visa' })],
  );
  assert.equal(generic.ambiguous, true);
  const study = await catalogueIdentity(
    record({ title: 'Study permit', source: 'https://different.test/' }),
    new Map(),
    [pathway({ title: 'Student visa' })],
  );
  assert.equal(study.ambiguous, true);
  const trackedSource = await catalogueIdentity(
    record({
      title: 'Study permit',
      source: 'https://www.authority.test/study/?utm_source=feed#apply',
    }),
    new Map(),
    [pathway({ title: 'Study permit', source: 'https://authority.test/study' })],
  );
  assert.deepEqual(trackedSource, { id: 'existing-skilled-worker', ambiguous: false });
});

test('cross-provider imports share a pathway and uncertain duplicates stay hidden until mapped', async () => {
  const runtime = startLocal();
  const originalFetch = globalThis.fetch;
  try {
    const db = await prepareTestCatalogue(runtime);
    const env = {
      DB: db,
      DOCUMENTS: await runtime.getR2Bucket('DOCUMENTS'),
      IMMIGRATIONOK_API_KEY: 'fixture',
      SHERPA_API_KEY: 'fixture',
    } as unknown as Env;
    let uncertain = false;
    let renamed = false;
    globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.joinsherpa.io') {
        const product = {
          type: 'visa',
          status: 'ACTIVE',
          programId: 'unrelated-supplier-id',
          productId: 'second-provider-record',
          name: renamed
            ? 'New supplier programme label'
            : 'Apply for a Cultural Exchange Visitor permit',
          officialSourceUrl: 'https://different.example.test/france/visit',
          eligibleNationalities: [{ value: 'NGA' }],
          destinations: [{ value: 'FRA' }],
        };
        return Response.json(
          uncertain
            ? [
                product,
                {
                  ...product,
                  programId: 'possible-duplicate',
                  productId: 'uncertain',
                  name: 'Extended Cultural Exchange Visitor visa',
                },
                {
                  ...product,
                  programId: 'possible-duplicate',
                  productId: 'uncertain-express',
                  name: 'Extended Cultural Exchange Visitor visa',
                },
              ]
            : [product],
        );
      }
      if (url.pathname.endsWith('/meta'))
        return Response.json({ destinations: ['FR'] });
      if (url.pathname.endsWith('/pathways'))
        return Response.json({
          pathways: [
            {
              visa: 'first-provider-id',
              name: 'Cultural Exchange Visitor visa',
              category: 'visit',
              source: 'https://authority.example.test/cultural-exchange',
            },
          ],
        });
      return Response.json({ documents: [{ id: 'passport', name: 'Passport' }] });
    };
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1 WHERE id IN ('immigrationok','sherpa')",
      )
      .run();
    await beginImports(env, 'immigrationok');
    await beginImports(env, 'sherpa');
    const canonical = await db
      .prepare(
        "SELECT pathway_id FROM current_visa_sources WHERE provider='immigrationok'",
      )
      .first<string>('pathway_id');
    assert.ok(canonical);
    assert.equal(
      await db
        .prepare("SELECT pathway_id FROM current_visa_sources WHERE provider='sherpa'")
        .first('pathway_id'),
      canonical,
    );
    assert.equal(
      await db
        .prepare(
          "SELECT count(*) AS total FROM visible_pathways WHERE country_code='FR' AND title LIKE '%Cultural%'",
        )
        .first<number>('total'),
      1,
    );

    uncertain = true;
    for (let refresh = 0; refresh < 2; refresh++) {
      await beginImports(env, 'sherpa');
      const pending = await db
        .prepare(
          "SELECT s.pathway_id,s.needs_mapping FROM visa_sources s JOIN visa_providers p ON p.id=s.provider AND p.active_run=s.run WHERE s.external_id LIKE 'FR-uncertain%'",
        )
        .all<{ pathway_id: string; needs_mapping: number }>();
      assert.equal(pending.results.length, 2);
      for (const source of pending.results) {
        assert.equal(source.needs_mapping, 1);
        assert.equal(
          await db
            .prepare('SELECT count(*) AS total FROM visible_pathways WHERE id=?')
            .bind(source.pathway_id)
            .first<number>('total'),
          0,
        );
      }
    }
    for (const external of ['uncertain', 'uncertain-express']) {
      await db
        .prepare(
          'INSERT INTO visa_aliases(provider,external_id,pathway_id) VALUES(?,?,?)',
        )
        .bind('sherpa', 'FR-' + external, canonical)
        .run();
    }
    await beginImports(env, 'sherpa');
    assert.equal(
      await db
        .prepare(
          "SELECT count(*) AS total FROM current_visa_sources WHERE provider='sherpa' AND pathway_id=?",
        )
        .bind(canonical)
        .first<number>('total'),
      3,
    );
    renamed = true;
    uncertain = false;
    await beginImports(env, 'sherpa');
    assert.equal(
      await db
        .prepare("SELECT pathway_id FROM current_visa_sources WHERE provider='sherpa'")
        .first('pathway_id'),
      canonical,
    );
  } finally {
    globalThis.fetch = originalFetch;
    await runtime.dispose();
  }
});
