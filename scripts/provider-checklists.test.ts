import { beginImports } from '@/routes/api/providers/helpers/catalogue.ts';
import type { Pathway, VisaRecord } from '@shared/domain.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareLocal, startLocal } from './runtime.ts';

test('provider imports extract supported documents and preserve them in saved applications', async () => {
  const runtime = startLocal();
  const originalFetch = globalThis.fetch;
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    const model = 'fixture/checklist-model';
    const official = 'https://authority.example/visitor-visa';
    const guidance = official + '/documents';
    const env = {
      DB: db,
      DOCUMENTS: await runtime.getR2Bucket('DOCUMENTS'),
      OPENROUTER_API_KEY: 'fixture',
      SHERPA_API_KEY: 'fixture',
    } as Env;
    let description = 'A copy of your passport is required.';
    let modelCalls = 0;
    let modelFails = false;
    globalThis.fetch = async (resource, options) => {
      const url = new URL(String(resource));
      if (url.host === 'api.joinsherpa.io') {
        return Response.json([
          {
            status: 'ACTIVE',
            type: 'visa',
            productId: 'checklist-fixture',
            name: 'Fixture visitor visa',
            description,
            officialSourceUrl: official,
            destinations: ['TUR'],
            eligibleNationalities: ['NGA', 'CAN'],
          },
        ]);
      }
      if (url.href !== 'https://openrouter.ai/api/v1/responses')
        return originalFetch(resource, options);
      modelCalls++;
      const request = JSON.parse(String(options?.body));
      assert.equal(request.model, model);
      assert.match(
        JSON.parse(request.input).provider_evidence,
        /copy of your passport/,
      );
      assert.equal(JSON.parse(request.input).official_route_url, official);
      assert.equal(request.tools[0].type, 'openrouter:web_search');
      if (modelFails)
        return new Response('upstream private diagnostics', { status: 503 });
      const document = {
        label: 'Passport copy',
        detail: 'Save a clear copy of your passport for your application.',
        evidence: 'A copy of your passport is required.',
        source: null,
        documentTag: 'passport',
      };
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  items: [
                    document,
                    { ...document, label: 'Duplicate passport copy' },
                    {
                      label: 'Travel itinerary',
                      detail:
                        'Include an itinerary if applying with a Nigerian passport.',
                      evidence: 'Applicants from Nigeria must provide an itinerary.',
                      source: guidance,
                      documentTag: 'itinerary',
                      passport_countries: ['NG'],
                    },
                    {
                      ...document,
                      label: 'Unverified requirement',
                      documentTag: null,
                      evidence: 'A fabricated document is required.',
                    },
                    {
                      ...document,
                      label: 'Another route requirement',
                      documentTag: null,
                      source: 'https://authority.example/student-visa/documents',
                    },
                    {
                      ...document,
                      label: 'Incompatible passport requirement',
                      documentTag: null,
                      passport_countries: ['GB'],
                    },
                  ],
                }),
                annotations: [
                  guidance,
                  'https://authority.example/student-visa/documents',
                ].map((url) => ({ type: 'url_citation', url })),
              },
            ],
          },
        ],
      });
    };
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1, checklist_model=? WHERE id='sherpa'",
      )
      .bind(model)
      .run();
    await beginImports(env, 'sherpa');
    const catalogue = () =>
      db
        .prepare(
          "SELECT pathway_id, payload FROM current_visa_sources WHERE provider='sherpa'",
        )
        .first<{ pathway_id: string; payload: string }>();
    const first = await catalogue();
    assert.ok(first);
    const firstRecord = JSON.parse(first.payload) as VisaRecord;
    const firstChecklist = firstRecord.requirements;
    assert.equal(firstRecord.checklistAvailable, true);
    assert.equal(modelCalls, 1);
    assert.deepEqual(firstChecklist.map((step) => step.label).sort(), [
      'Passport copy',
      'Travel itinerary',
      'Your supporting documents',
    ]);
    assert.equal(
      firstChecklist.find((step) => step.label === 'Travel itinerary')?.source,
      guidance,
    );

    await beginImports(env, 'sherpa');
    assert.equal(modelCalls, 1);
    assert.deepEqual(
      JSON.parse((await catalogue())?.payload ?? '{}').requirements,
      firstChecklist,
    );

    const ownerEmail = await db
      .prepare('SELECT email FROM backoffice_admins WHERE owner=1')
      .first<string>('email');
    assert.ok(ownerEmail);
    const token = 'provider-checklist-fixture'.padEnd(43, 'a');
    await db
      .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
      .bind('checklist-owner', ownerEmail, 'Checklist Owner')
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'checklist-owner',
        Date.now() + 3600000,
        ownerEmail,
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
    const response = await runtime.dispatchFetch(origin + '/api/plans', {
      method: 'POST',
      headers,
      body: JSON.stringify({ pathwayId: first.pathway_id, passport: 'CA' }),
    });
    assert.equal(response.status, 201, await response.clone().text());
    const { id } = (await response.json()) as { id: string };
    const plan = await runtime.dispatchFetch(origin + '/plan/' + id, { headers });
    assert.equal(plan.status, 200);
    const html = await plan.text();
    assert.match(html, /Passport copy/);
    assert.match(html, /Add document/);
    const snapshot = await runtime.dispatchFetch(origin + '/api/plans/' + id, {
      headers,
    });
    assert.equal(snapshot.status, 200);
    const { pathway } = (await snapshot.json()) as { pathway: Pathway };
    assert.ok(!pathway.requirements.some((step) => step.label === 'Travel itinerary'));

    await db
      .prepare(
        "UPDATE visa_sources SET checklist=json_set(checklist,'$.checkedAt',0) WHERE provider='sherpa'",
      )
      .run();
    modelFails = true;
    await beginImports(env, 'sherpa');
    assert.equal(modelCalls, 2);
    assert.deepEqual(
      JSON.parse((await catalogue())?.payload ?? '{}').requirements,
      firstChecklist,
    );
    const run = await db
      .prepare(
        "SELECT status, checklist_model, checklist_failures, checklist_issue FROM catalogue_runs WHERE provider='sherpa' ORDER BY created_at DESC LIMIT 1",
      )
      .first<{
        status: string;
        checklist_model: string;
        checklist_failures: number;
        checklist_issue: string;
      }>();
    assert.equal(run?.status, 'succeeded');
    assert.equal(run?.checklist_model, model);
    assert.equal(run?.checklist_failures, 1);
    assert.match(run?.checklist_issue ?? '', /HTTP 503/);
    assert.doesNotMatch(run?.checklist_issue ?? '', /private diagnostics/);

    description += ' The document must be in colour.';
    await beginImports({ ...env, OPENROUTER_API_KEY: undefined }, 'sherpa');
    assert.equal(modelCalls, 2);
    assert.deepEqual(
      JSON.parse((await catalogue())?.payload ?? '{}').requirements.map(
        (item: { id: string }) => item.id,
      ),
      ['supporting-files'],
    );
  } finally {
    globalThis.fetch = originalFetch;
    await runtime.dispose();
  }
});
