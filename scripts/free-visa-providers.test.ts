import {
  govUkRoutes,
  GovUk,
} from '@/routes/api/providers/helpers/visa-data-providers/gov-uk.ts';
import { nomadTerminalRoutes } from '@/routes/api/providers/helpers/visa-data-providers/nomad-terminal.ts';
import { advancePublicationQueue } from '@/routes/api/pathways/helpers/publication-queue.ts';
import { beginImports } from '@/routes/api/providers/helpers/catalogue.ts';
import { reviewResult } from '@/routes/api/providers/helpers/opaige.ts';
import type { DirectoryAdminRow } from '@shared/types.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { migrationFiles, prepareLocal, startLocal } from './runtime.ts';
import { migrationStatements } from './migrations.ts';

const programme = {
  id: 'thailand-dtv',
  iso2: 'TH',
  country: 'Thailand',
  officialName: 'Destination Thailand Visa',
  status: 'open',
  officialSourceUrl: 'https://london.thaiembassy.org/en/page/destination-thailand-visa',
  checked: '2026-09-29',
  minIncome: {
    amount: null,
    basis: 'No income threshold established. A savings test applies.',
  },
  savingsAlternative: {
    amount: 500000,
    currency: 'THB',
    text: 'Proof of funds of at least 500,000 THB',
    source: 'https://singapore.thaiembassy.org/en/page/dtv-visa-workcation',
  },
  duration: {},
  governmentFee: {},
  processingTime: {},
  whereToApply: {},
  healthInsurance: {},
  dependants: {},
};
const guidance = {
  links: {
    children: [
      {
        title: 'Skilled Worker visa',
        base_path: '/skilled-worker-visa',
        document_type: 'guide',
      },
      {
        title: 'Apply for the Global Talent visa',
        base_path: '/global-talent',
        document_type: 'guide',
      },
      {
        title: 'UK visa sponsorship for employers',
        base_path: '/uk-visa-sponsorship-employers',
        document_type: 'guide',
      },
      {
        title: 'Withdrawn visa',
        base_path: '/old-visa',
        document_type: 'guide',
        withdrawn: true,
      },
      {
        title: 'Check if you need a UK visa',
        base_path: '/check-uk-visa',
        document_type: 'answer',
      },
    ],
  },
};

test('free catalogue adapters retain sources and funds without claiming eligibility', async () => {
  const routes = govUkRoutes(guidance, 'Work');
  assert.equal(routes.length, 2);
  assert.equal(routes[1].source, 'https://www.gov.uk/global-talent');
  assert.deepEqual(routes[0].rules, []);
  assert.match(routes[0].eligibility, /does not establish/);
  const nomads = nomadTerminalRoutes([
    programme,
    { ...programme, id: 'closed', status: 'closed' },
  ]);
  assert.equal(nomads.length, 1);
  assert.equal(nomads[0].category, 'Digital nomad');
  assert.match(
    nomads[0].requirements.find((item) => item.id === 'savings')!.detail,
    /500000 THB/,
  );
  assert.deepEqual(nomads[0].facts, {});
  assert.equal(
    nomads[0].requirements.at(-1)?.source,
    'https://nomadterminal.com/visas/',
  );
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  try {
    globalThis.fetch = async (input) => {
      requested.push(String(input));
      return Response.json(guidance);
    };
    const provider = new GovUk();
    let cursor = {};
    for (const purpose of ['Visit', 'Work', 'Study']) {
      const page = await provider.page(cursor);
      assert.equal(page.records[0].category, purpose);
      cursor = page.next ?? {};
      if (purpose === 'Study') assert.equal(page.next, null);
    }
    assert.equal(requested.length, 3);
    await assert.rejects(provider.page({ section: 3 }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('nomad imports remain drafts and purpose changes immediately remove source visibility', async () => {
  const runtime = startLocal();
  const originalFetch = globalThis.fetch;
  try {
    const db = await prepareLocal(runtime);
    const env = {
      DB: db,
      DOCUMENTS: await runtime.getR2Bucket('DOCUMENTS'),
    } as unknown as Env;
    globalThis.fetch = async (input) =>
      String(input).includes('githubusercontent')
        ? Response.json([programme])
        : Response.json(guidance);
    await db
      .prepare("UPDATE visa_providers SET enabled=1 WHERE id='nomadterminal'")
      .run();
    await beginImports(env, 'nomadterminal');
    const draft = await db
      .prepare(
        "SELECT id,published,category FROM pathways WHERE category='Digital nomad'",
      )
      .first<{ id: string; published: number; category: string }>();
    assert.ok(draft);
    assert.equal(draft.published, 0);
    assert.equal(
      await db
        .prepare('SELECT count(*) AS n FROM visible_pathways WHERE id=?')
        .bind(draft.id)
        .first<number>('n'),
      0,
    );
    await db.prepare('UPDATE pathways SET published=1 WHERE id=?').bind(draft.id).run();
    assert.equal(
      await db
        .prepare('SELECT count(*) AS n FROM visible_pathways WHERE id=?')
        .bind(draft.id)
        .first<number>('n'),
      1,
    );
    await db
      .prepare("UPDATE visa_providers SET purposes='[]' WHERE id='nomadterminal'")
      .run();
    assert.equal(
      await db
        .prepare('SELECT count(*) AS n FROM visible_pathways WHERE id=?')
        .bind(draft.id)
        .first<number>('n'),
      0,
    );
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1,purposes='[\"Visit\"]' WHERE id='govuk'",
      )
      .run();
    await beginImports(env, 'govuk');
    assert.equal(
      await db
        .prepare(
          "SELECT count(*) AS n FROM visa_sources WHERE provider='govuk' AND json_extract(payload,'$.category')!='Visit'",
        )
        .first<number>('n'),
      0,
    );
  } finally {
    globalThis.fetch = originalFetch;
    await runtime.dispose();
  }
});

test('automatic publication requires official evidence and preserves staff decisions', async () => {
  const runtime = startLocal();
  const originalFetch = globalThis.fetch;
  try {
    const db = await prepareLocal(runtime);
    const env = {
      DB: db,
      DOCUMENTS: await runtime.getR2Bucket('DOCUMENTS'),
      OPENROUTER_API_KEY: 'fixture',
    } as Env;
    const source = 'https://www.thaievisa.go.th/fixture';
    const route = { ...programme, officialSourceUrl: source };
    const opening = 'The Destination Thailand Visa is open for applications.';
    const criterion = 'Remote workers employed outside Thailand may apply.';
    const document = 'Provide a signed employment agreement with your application.';
    let quote = 'An invented quotation about eligibility.';
    let officialChecks = 0;
    let editDuringCheck = false;
    let feed = [route];
    globalThis.fetch = async (input, options) => {
      const url = String(input);
      if (url.includes('githubusercontent')) return Response.json(feed);
      if (url === source) {
        officialChecks++;
        if (editDuringCheck) {
          await db
            .prepare(
              'UPDATE pathways SET editor_override=1,revision=revision+1,publication_review=NULL WHERE imported=1',
            )
            .run();
        }
        return new Response([opening, criterion, document].join(' '), {
          headers: { 'Content-Type': 'text/html' },
        });
      }
      assert.equal(url, 'https://openrouter.ai/api/v1/responses');
      if (JSON.parse(String(options?.body)).tools) return Response.json({ output: [] });
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  open: true,
                  reason: 'This authority confirms applications are open. '.repeat(8),
                  openingQuote: opening,
                  summary: { value: opening, quote: opening },
                  eligibility: { value: criterion, quote },
                  fees: {
                    value: 'Unsupported fee',
                    quote: 'This fee was never stated.',
                  },
                  documents: [
                    {
                      label: 'Employment agreement',
                      guidance: { value: document, quote: document },
                    },
                  ],
                }),
              },
            ],
          },
        ],
      });
    };
    await db
      .prepare("UPDATE visa_providers SET enabled=1 WHERE id='nomadterminal'")
      .run();
    await beginImports(env, 'nomadterminal');
    const read = () =>
      db
        .prepare(
          "SELECT published,editor_override,summary,fees,requirements,json_extract(publication_review,'$.state') AS state FROM pathways WHERE imported=1 AND category='Digital nomad'",
        )
        .first<{
          published: number;
          editor_override: number;
          summary: string;
          fees: string;
          requirements: string;
          state: string | null;
        }>();
    await Promise.all([advancePublicationQueue(env), advancePublicationQueue(env)]);
    assert.equal(officialChecks, 1);
    assert.equal((await read())?.state, 'blocked');
    assert.equal((await read())?.published, 0);
    const origin = (await runtime.ready).origin;
    const email = await db
      .prepare('SELECT email FROM backoffice_admins WHERE owner=1')
      .first<string>('email');
    assert.ok(email);
    const token = 'publication-fixture'.padEnd(43, 'a');
    await db
      .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
      .bind('publication-staff', email, 'Staff')
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'publication-staff',
        Date.now() + 3600000,
        email,
      )
      .run();
    const headers = {
      Cookie: 'vc_session=' + token,
      Origin: origin,
      'Content-Type': 'application/json',
    };
    const accept = await runtime.dispatchFetch(origin + '/api/policies/accept', {
      method: 'POST',
      headers,
      body: JSON.stringify({ accepted: { cookies: '1', terms: '1' } }),
    });
    assert.equal(accept.status, 200);
    const response = await runtime.dispatchFetch(
      origin + '/api/admin/pathways?view=list',
      { headers },
    );
    assert.equal(response.status, 200);
    const rows = (await response.json()) as DirectoryAdminRow[];
    const pending = rows.find((row) => row.canRetryPublication);
    assert.ok(pending);
    assert.equal(pending.directoryVisible, false);
    assert.match(pending.pendingReason ?? '', /substantiate/);
    const retry = await runtime.dispatchFetch(
      origin + '/api/admin/pathways/' + pending.id + '/retry-publication',
      { method: 'POST', headers, body: '{}' },
    );
    assert.equal(retry.status, 200);
    quote = criterion;
    await advancePublicationQueue(env);
    assert.equal((await read())?.published, 1);
    assert.equal((await read())?.state, 'verified');
    await advancePublicationQueue(env);
    const enriched = await read();
    assert.equal(enriched?.state, 'enriched');
    assert.equal(enriched?.fees, '');
    assert.equal(enriched?.summary, opening);
    assert.deepEqual(
      JSON.parse(enriched?.requirements ?? '[]').map(
        (step: { label: string }) => step.label,
      ),
      ['Data: Nomad Terminal', 'Employment agreement'],
    );
    feed = [{ ...route, checked: '2026-10-01' }];
    await beginImports(env, 'nomadterminal');
    assert.equal((await read())?.published, 0);
    editDuringCheck = true;
    await advancePublicationQueue(env);
    assert.equal((await read())?.state, null);
    assert.equal((await read())?.editor_override, 1);
    assert.equal((await read())?.published, 0);
    const checks = officialChecks;
    await advancePublicationQueue(env);
    assert.equal(officialChecks, checks);
  } finally {
    globalThis.fetch = originalFetch;
    await runtime.dispose();
  }
});

test('D1 category upgrade retains saved plans, history, sources and triggers', async () => {
  const runtime = startLocal();
  try {
    const db = await runtime.getD1Database('DB');
    const migrations = await migrationFiles();
    const upgrade = migrations.findIndex((file) =>
      file.name.includes('0002_fair_spectrum'),
    );
    assert.ok(upgrade > 0);
    for (const file of migrations.slice(0, upgrade))
      await db.batch(
        migrationStatements(file.sql).map((statement) => db.prepare(statement)),
      );
    await db
      .prepare(
        "INSERT INTO users(id,email,name) VALUES('upgrade-user','upgrade@example.com','Upgrade')",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,reviewed_on) VALUES('upgrade-path','UK','GB','Visitor','Visit','','','[]','https://www.gov.uk/standard-visitor','','','2026-12-05')",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO plans(id,user_id,pathway_id,snapshot) VALUES('upgrade-plan','upgrade-user','upgrade-path','{}')",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO member_pathway_history VALUES('upgrade-user','upgrade-path',123)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO visa_sources(provider,run,external_id,pathway_id,payload,expires) VALUES('sherpa','upgrade','source','upgrade-path','{}','2027-01-01')",
      )
      .run();
    await db.batch(
      migrationStatements(migrations[upgrade].sql).map((statement) =>
        db.prepare(statement),
      ),
    );
    assert.equal(
      await db
        .prepare("SELECT pathway_id FROM plans WHERE id='upgrade-plan'")
        .first('pathway_id'),
      'upgrade-path',
    );
    assert.equal(
      await db
        .prepare(
          "SELECT last_viewed FROM member_pathway_history WHERE user_id='upgrade-user'",
        )
        .first('last_viewed'),
      123,
    );
    assert.equal(
      await db
        .prepare("SELECT count(*) AS n FROM visa_sources WHERE run='upgrade'")
        .first('n'),
      1,
    );
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
    assert.equal(
      await db
        .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='trigger'")
        .first('n'),
      13,
    );
    await db
      .prepare("UPDATE pathways SET category='Digital nomad' WHERE id='upgrade-path'")
      .run();
  } finally {
    await runtime.dispose();
  }
});

test('document findings reference the original files and handle structured supplier summaries', () => {
  const result = reviewResult(
    {
      id: 'check',
      summary: { high: 1 },
      findings: [
        {
          title: 'Conflicting dates',
          fix: 'Correct the date',
          evidence: [{ page: 3 }],
        },
      ],
      unread_pages: [{ page: 4, reason: 'Blurred scan' }],
    },
    [{ id: 'bank', name: 'Bank.pdf', start: 2, end: 4 }],
  );
  assert.equal(result.findings[0].evidence[0].localPage, 2);
  assert.equal(result.unread[0].file, 'Bank.pdf');
  assert.equal(result.unread[0].localPage, 3);
});
