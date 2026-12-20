import { sendReviewJob } from '@/routes/api/support/helpers/review-jobs.ts';
import { minor } from '@/routes/api/billing/helpers/money.ts';
import { unpack } from '@/routes/api/pathways/helpers/catalogue.ts';
import { opaigeWebhook, serviceWork } from '@/routes/api/plans/helpers/work.ts';
import {
  conditionalRules,
  estimateCharges,
} from '@/routes/api/profile/helpers/conditions.ts';
import { evaluateVisa } from '@/routes/api/profile/helpers/eligibility.ts';
import {
  advanceImports,
  beginImports,
  enrichPathway,
} from '@/routes/api/providers/helpers/catalogue.ts';
import {
  Opaige,
  reviewPDF,
  reviewResult,
} from '@/routes/api/providers/helpers/opaige.ts';
import {
  availableQuote,
  offerPrice,
  checkoutReady,
} from '@/routes/api/providers/helpers/pricing.ts';
import { type Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { prepareTestCatalogue, startLocal } from './runtime.ts';

test('Offer overrides and party estimates keep government fees and proof of funds separate', () => {
  const o = {
    service: 'filing',
    route: 'au-600',
    currency: 'USD',
    supplier: '7.50',
    government: '100',
    default_mode: 'percent',
    default_markup: '20',
    default_currency: 'USD',
  };
  assert.equal(offerPrice(o).total, '109.00');
  assert.equal(
    offerPrice({ ...o, markup_mode: 'flat', markup: '2.25' }).total,
    '109.75',
  );
  assert.equal(
    offerPrice({ ...o, markup_mode: 'percent', markup: '0' }).total,
    '107.50',
  );
  assert.throws(() =>
    offerPrice({ ...o, default_mode: 'flat', default_currency: 'NGN' }),
  );
  assert.throws(() => minor('1.001', 'USD'));
  assert.throws(() => minor(null, 'USD'));
  const lines = [
    { label: 'Application', basis: 'per_person', amount: 12, currency: 'USD' },
    { kind: 'proof_of_funds', amount: 50000, currency: 'GBP' },
  ];
  assert.deepEqual(estimateCharges(lines, { dependants: 2 }), {
    totals: { USD: 36 },
    missing: [],
  });
  assert.deepEqual(estimateCharges(lines, {}), {
    totals: {},
    missing: ['Application'],
  });
  const rule = {
    field: 'age',
    op: 'gte',
    unit: 'years',
    value: 21,
    source: 'https://example.test/visa',
    label: 'Minimum age',
  };
  assert.equal(conditionalRules([rule], { age: 18 })[0].state, 'unmet');
  assert.equal(
    conditionalRules(
      [
        {
          ...rule,
          exceptions: [
            { field: 'residence', op: 'in', unit: 'country', value: ['CA'] },
          ],
        },
      ],
      { age: 18 },
    )[0].state,
    'unknown',
  );
  assert.equal(
    evaluateVisa({ facts: {}, passports: [] }, {}, ['NG']).state,
    'More information needed',
  );
});

test('Two catalogue adapters stage, deduplicate, keep the last good feed and expire disabled listings', async () => {
  const runtime = startLocal();
  const fetchOriginal = globalThis.fetch;
  try {
    const db = await prepareTestCatalogue(runtime);
    const env = {
      DB: db,
      DOCUMENTS: await runtime.getR2Bucket('DOCUMENTS'),
      IMMIGRATIONOK_API_KEY: 'fixture',
      SHERPA_API_KEY: 'fixture',
    } as unknown as Env;
    let broken = false;
    let large = false;
    let revised = false;
    let providerStatus = 200;
    const product = {
      type: 'visa',
      status: 'ACTIVE',
      programId: 'same-programme',
      productId: 'visitor-1',
      name: 'Fictional visitor visa',
      eligibleNationalities: [{ value: 'NGA' }],
      destinations: [{ value: 'TUR' }],
      pricing: {
        price: 40,
        currency: 'USD',
        breakdown: [{ type: 'GOVERNMENT_FEE', price: 35 }],
      },
    };
    globalThis.fetch = async (input) => {
      const u = new URL(String(input));
      if (u.hostname === 'api.joinsherpa.io' && providerStatus !== 200)
        return new Response('private provider diagnostic', { status: providerStatus });
      if (u.hostname === 'api.joinsherpa.io')
        return Response.json(
          broken
            ? { unexpected: [] }
            : large
              ? Array.from({ length: 26 }, (_, i) => ({
                  ...product,
                  productId: 'visa-' + i,
                }))
              : revised
                ? [
                    { ...product, description: 'Updated documentation.' },
                    { ...product, productId: 'single-entry' },
                  ]
                : [product, { ...product, productId: 'express' }],
        );
      if (u.pathname.endsWith('/meta')) return Response.json({ destinations: ['CA'] });
      if (u.pathname.endsWith('/pathways'))
        return Response.json({
          pathways: [
            {
              visa: 'study-permit',
              name: 'Study Permit',
              category: 'study',
              source: 'https://example.test/authority',
            },
          ],
        });
      assert.match(u.pathname, /checklist$/);
      return Response.json({
        documents: [{ id: 'admission', name: 'Admission letter' }],
      });
    };
    await db
      .prepare(
        "UPDATE visa_providers SET enabled=1 WHERE id IN ('sherpa','immigrationok')",
      )
      .run();
    await beginImports(env);
    const result = await db
      .prepare('SELECT id,last_error FROM visa_providers WHERE last_error IS NOT NULL')
      .all();
    assert.deepEqual(result.results, []);
    const path = await db
      .prepare("SELECT * FROM visible_pathways WHERE country_code='TR'")
      .first<any>();
    assert.ok(path);
    assert.equal(
      (
        await db
          .prepare('SELECT COUNT(*) n FROM current_visa_sources WHERE pathway_id=?')
          .bind(path.id)
          .first<any>()
      ).n,
      2,
    );
    assert.equal(
      (
        await db
          .prepare(
            "SELECT pathway_id FROM current_visa_sources WHERE provider='immigrationok'",
          )
          .first<any>()
      ).pathway_id,
      'canada-study',
    );
    const original = path.revision;
    await beginImports(env);
    assert.equal(
      (
        await db
          .prepare('SELECT revision FROM pathways WHERE id=?')
          .bind(path.id)
          .first<any>()
      ).revision,
      original,
    );
    const latestSherpaRun = () =>
      db
        .prepare(
          "SELECT * FROM catalogue_runs WHERE provider='sherpa' ORDER BY created_at DESC LIMIT 1",
        )
        .first<{
          id: string;
          status: string;
          trigger: string;
          retries: number;
          last_retry: string | null;
          reason: string | null;
        }>();
    const unchanged = await latestSherpaRun();
    assert.equal(unchanged?.status, 'succeeded');
    assert.equal(
      await db
        .prepare('SELECT count(*) AS total FROM catalogue_run_changes WHERE run=?')
        .bind(unchanged?.id)
        .first<number>('total'),
      0,
    );
    revised = true;
    await db
      .prepare("UPDATE visa_providers SET next_import_at=0 WHERE id='sherpa'")
      .run();
    await beginImports(env, 'sherpa', true);
    const updated = await latestSherpaRun();
    assert.equal(updated?.trigger, 'scheduled');
    assert.equal(updated?.status, 'succeeded');
    const changes = await db
      .prepare(
        'SELECT external_id, kind, fields FROM catalogue_run_changes WHERE run=? ORDER BY external_id',
      )
      .bind(updated?.id)
      .all();
    assert.deepEqual(changes.results, [
      { external_id: 'TR-express', kind: 'removed', fields: '[]' },
      { external_id: 'TR-single-entry', kind: 'added', fields: '[]' },
      { external_id: 'TR-visitor-1', kind: 'updated', fields: '["summary"]' },
    ]);
    const cards = (await (
      await runtime.dispatchFetch('http://localhost/api/pathways')
    ).json()) as any[];
    assert.deepEqual(cards.find((p) => p.id === path.id).passport_countries, ['NG']);
    large = true;
    await beginImports(env, 'sherpa');
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*) n FROM current_visa_sources WHERE provider='sherpa'",
          )
          .first<any>()
      ).n,
      2,
    );
    await advanceImports(env);
    await advanceImports(env);
    assert.equal(
      (
        await db
          .prepare(
            "SELECT count(*) n FROM current_visa_sources WHERE provider='sherpa'",
          )
          .first<any>()
      ).n,
      26,
    );
    providerStatus = 429;
    await beginImports(env, 'sherpa');
    const retry = await latestSherpaRun();
    assert.equal(retry?.status, 'retrying');
    assert.equal(retry?.retries, 1);
    assert.match(retry?.last_retry ?? '', /rate limit.*429/);
    providerStatus = 401;
    await db.prepare("UPDATE visa_providers SET lease_until=0 WHERE id='sherpa'").run();
    await advanceImports(env);
    const rejected = await latestSherpaRun();
    assert.equal(rejected?.id, retry?.id);
    assert.equal(rejected?.status, 'failed');
    assert.match(rejected?.reason ?? '', /rejected the API key.*401/);
    assert.doesNotMatch(rejected?.reason ?? '', /private provider diagnostic/);
    await beginImports({ ...env, SHERPA_API_KEY: undefined }, 'sherpa');
    assert.match((await latestSherpaRun())?.reason ?? '', /API key is missing/);
    providerStatus = 200;
    broken = true;
    await beginImports(env, 'sherpa');
    assert.ok(
      (
        await db
          .prepare("SELECT last_error FROM visa_providers WHERE id='sherpa'")
          .first<any>()
      ).last_error,
    );
    await db.prepare("UPDATE visa_providers SET enabled=0 WHERE id='sherpa'").run();
    assert.equal((await enrichPathway(env, unpack(path))).informationOnly, true);
    await db
      .prepare("UPDATE visa_sources SET expires='2001-01-01' WHERE provider='sherpa'")
      .run();
    assert.equal(
      await db
        .prepare('SELECT id FROM visible_pathways WHERE id=?')
        .bind(path.id)
        .first(),
      null,
    );
  } finally {
    globalThis.fetch = fetchOriginal;
    await runtime.dispose();
  }
});

test('Opaige maps review evidence, waits for the declaration and reconciles an uncertain government filing once', async () => {
  const runtime = startLocal();
  const original = globalThis.fetch;
  try {
    const db = await prepareTestCatalogue(runtime);
    const bucket = await runtime.getR2Bucket('DOCUMENTS');
    const env = { DB: db, DOCUMENTS: bucket, OPAIGE_API_KEY: 'test' } as unknown as Env;
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const data = await pdf.save();
    await db
      .prepare(
        "INSERT INTO users(id,name,email) VALUES('member','Example','example@example.test')",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO plans(id,user_id,pathway_id,snapshot) VALUES('plan','member','uk-visitor','{}')",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO documents(id,plan_id,user_id,item_id,name,mime,size,status) VALUES('file','plan','member','passport','Test.pdf','application/pdf',?,'ready')",
      )
      .bind(data.length)
      .run();
    await bucket.put('member/file', data);
    const prepared = await reviewPDF(env, 'member', [{ id: 'file', name: 'Test.pdf' }]);
    assert.equal(prepared.pages[0].end, 1);
    assert.equal(
      reviewResult(
        {
          id: 'r',
          findings: [
            { title: 'Date mismatch', evidence: [{ page: 1, text: 'Example' }] },
          ],
          unread_pages: [1],
        },
        prepared.pages,
      ).findings[0].evidence[0].file,
      'Test.pdf',
    );
    let providerRequests = 0;
    let signed = false;
    let submitted = false;
    let submits = 0;
    let available = 0;
    let official = 20;
    let feePaid = false;
    globalThis.fetch = async (input, init) => {
      const p = new URL(String(input)).pathname;
      if (p.endsWith('/fee-balance'))
        return Response.json({
          currency: 'USD',
          available,
          routes: [
            {
              visa: 'au-600',
              government_fee: { currency: 'USD', amount: official },
              required_usd: official + 1,
            },
          ],
        });
      if (p.endsWith('/file-review')) {
        providerRequests++;
        assert.ok(init?.body instanceof FormData);
        return Response.json({
          id: 'r1',
          findings: [{ title: 'Check page', evidence: [{ page: 1 }] }],
          unread_pages: [1],
        });
      }
      if (p.endsWith('/submissions/intakes'))
        return Response.json({
          id: 'ci_test',
          intake_url: 'https://example.test/intake',
        });
      if (p.endsWith('/intakes/ci_test'))
        return Response.json({ status: 'answered', submission: { id: 's_test' } });
      if (p.endsWith('/account'))
        return Response.json({
          declaration_accepted_at: signed ? '2026-12-01' : null,
          sign_url: 'https://example.test/sign',
        });
      if (p.endsWith('/submit')) {
        submits++;
        assert.equal(JSON.parse(String(init?.body)).fee_payment, 'balance');
        throw new Error('Fictional lost response');
      }
      return Response.json(
        submitted
          ? {
              submitted: true,
              paid: feePaid,
              trn: 'example-reference',
              fee: {
                state: 'settled',
                government_amount: 22,
                government_currency: 'USD',
              },
            }
          : { status: 'parked' },
      );
    };
    const order = async (id: string, service: string, selection: unknown, q: unknown) =>
      db
        .prepare(
          "INSERT INTO service_orders(id,user_id,plan_id,mode,service,selection,quote,created,expires,state,charge_id) VALUES(?,'member','plan','sandbox',?,?,?,0,0,'paid',?)",
        )
        .bind(id, service, JSON.stringify(selection), JSON.stringify(q), 'charge-' + id)
        .run();
    const get = async (id: string) =>
      db.prepare('SELECT * FROM service_orders WHERE id=?').bind(id).first<any>();
    const work = async () => {
      await db.prepare('UPDATE service_orders SET next_check=0').run();
      await serviceWork(env);
    };
    await db
      .prepare("UPDATE visa_providers SET enabled=1, purposes=? WHERE id='opaige'")
      .bind(JSON.stringify(['Visit']))
      .run();
    await db
      .prepare(
        "INSERT INTO visa_offers(id,pathway_id,service,route,enabled,currency,supplier,government,expires,markup_mode,markup,recheck_price) VALUES('check','uk-visitor','review','',1,'NGN','4500','0','2099-01-01','flat','15500','8000.00')",
      )
      .run();
    await assert.rejects(availableQuote(env, 'plan', 'check'));
    await db
      .prepare(
        "UPDATE review_settings SET fee='20000.00',repeat_fee='8000.00',currency='NGN'",
      )
      .run();
    const live = {
      ...env,
      BACHS_MODE: 'live' as const,
      BACHS_API_KEY: 'sk_live_test',
      BACHS_WEBHOOK_SECRET: 'test',
      OPAIGE_API_KEY: undefined,
    };
    assert.equal(checkoutReady(live, 'staff'), true);
    assert.equal(checkoutReady(live, 'filing'), false);
    const first = await availableQuote(env, 'plan', 'staff');
    assert.equal(first.total, '20000.00');
    const selection = {
      destination: 'GB',
      from: 'NG',
      purpose: 'tourism',
      providerConsent: true,
      category: 'Visit',
      consentedAt: new Date().toISOString(),
      files: [{ id: 'file', name: 'Test.pdf', mime: 'application/pdf' }],
    };
    await order('review', 'staff', selection, first);
    await work();
    assert.equal((await get('review')).state, 'staff_queue');
    assert.equal(providerRequests, 0);
    await sendReviewJob(env, 'review', 'member', 'admin', 'opaige', selection);
    await sendReviewJob(env, 'review', 'member', 'admin', 'opaige', selection);
    assert.equal(providerRequests, 2);
    assert.equal(
      await db
        .prepare(
          "SELECT count(*) FROM review_jobs WHERE state='complete' AND json_extract(report,'$.findings[0].title')='Check page'",
        )
        .first('count(*)'),
      2,
    );
    assert.equal((await get('review')).state, 'staff_queue');
    assert.equal((await get('review')).result, null);
    await db
      .prepare("UPDATE service_orders SET state='complete' WHERE id='review'")
      .run();
    const repeat = await availableQuote(env, 'plan', 'staff');
    assert.equal(repeat.total, '8000.00');
    assert.equal(repeat.repeat, true);
    assert.equal(
      (await availableQuote({ ...env, BACHS_MODE: 'live' }, 'plan', 'staff')).total,
      '20000.00',
    );
    const quote = { route: 'au-600', government: '20.00', currency: 'USD' };
    await assert.rejects(new Opaige(env).wallet(quote.route, quote));
    await order(
      'filing',
      'filing',
      {
        name: 'Example',
        email: 'example@example.test',
        nationality: 'NG',
        purpose: 'tourism',
      },
      quote,
    );
    await work();
    await work();
    assert.equal((await get('filing')).action_url, 'https://example.test/sign');
    env.OPAIGE_WEBHOOK_SECRET = 'fictional-signing-key';
    const callback = JSON.stringify({
      id: 'fixture-event',
      type: 'submission.updated',
      data: { ref: 'filing' },
    });
    const t = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', env.OPAIGE_WEBHOOK_SECRET)
      .update(t + '.' + callback)
      .digest('hex');
    const notify = () =>
      opaigeWebhook(
        new Request('https://example.test/api/webhooks/opaige', {
          method: 'POST',
          headers: { 'Opaige-Signature': 't=' + t + ',v1=' + signature },
          body: callback,
        }),
        env,
      );
    await notify();
    await notify();
    assert.equal(
      (await db.prepare('SELECT count(*) n FROM filing_events').first<any>()).n,
      1,
    );
    signed = true;
    await work();
    assert.equal((await get('filing')).state, 'awaiting_funds');
    available = 80;
    official = 24;
    await work();
    assert.equal((await get('filing')).state, 'extra_fee');
    const extra = await availableQuote(env, 'plan', 'difference-filing');
    assert.equal(extra.total, '4.00');
    assert.equal(submits, 0);
    await order('supplement', 'difference', { parent: 'filing' }, extra);
    await work();
    await work();
    await work();
    assert.equal(submits, 1);
    assert.equal((await get('filing')).state, 'reconciling');
    submitted = true;
    await work();
    assert.equal((await get('filing')).state, 'fee_due');
    feePaid = true;
    await work();
    assert.equal((await get('filing')).state, 'complete');
    assert.equal(submits, 1);
    assert.equal(
      (
        await db
          .prepare("SELECT amount FROM service_refunds WHERE order_id='filing'")
          .first<any>()
      ).amount,
      '2.00',
    );
  } finally {
    globalThis.fetch = original;
    await runtime.dispose();
  }
});

test('optional card storage and saved-card payments keep the original quote and require settlement', async () => {
  const requests: Array<{
    path: string;
    key: string | null;
    body: Record<string, unknown>;
  }> = [];
  const secret = 'saved-card-test';
  let chargeReference: unknown;
  let paymentSearchReady = true;
  const runtime = startLocal({
    bindings: {
      BACHS_API_KEY: 'sk_sandbox_test',
      BACHS_WEBHOOK_SECRET: secret,
      BACHS_MODE: 'sandbox',
    },
    outboundService: async (request: Request) => {
      const path = new URL(request.url).pathname;
      requests.push({
        path,
        key: request.headers.get('Idempotency-Key'),
        body:
          request.method === 'POST'
            ? ((await request.json()) as Record<string, unknown>)
            : {},
      });
      if (path === '/v1/customers')
        return Response.json({ customer_id: 'cust_saved_card' });
      if (path === '/v1/checkout-sessions')
        return Response.json({
          checkout_id: 'chk_saved_card',
          checkout_url: 'https://checkout.bachs.io/c/fixture',
        });
      if (path === '/v1/charges') {
        chargeReference = requests.at(-1)?.body.reference;
        return Response.json({ payment_id: 'ch_saved_card', status: 'processing' });
      }
      if (path === '/v1/payments')
        return Response.json({
          items: paymentSearchReady
            ? [{ reference: chargeReference, status: 'processing' }]
            : [],
        });
      if (path === '/v1/payments/ch_saved_card')
        return Response.json({
          reference: chargeReference,
          status: 'succeeded',
          amount: '16.00',
          currency: 'USD',
        });
      return new Response(null, { status: 404 });
    },
  });
  try {
    const db = await prepareTestCatalogue(runtime);
    const origin = (await runtime.ready).origin;
    const planId = crypto.randomUUID();
    const token = 'saved-card-member'.padEnd(43, 'a');
    await db
      .prepare(
        "INSERT INTO users(id,email,name) VALUES('card-user','card@example.test','Card User')",
      )
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'card-user',
        Date.now() + 3600000,
        'card@example.test',
      )
      .run();
    await db
      .prepare(
        "INSERT INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,published) VALUES('card-visit','United Kingdom','GB','Visit','Visit','','','[]','','','','2026-01-01',1)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO plans(id,user_id,pathway_id,snapshot) VALUES(?,'card-user','card-visit',?)",
      )
      .bind(
        planId,
        JSON.stringify({ id: 'card-visit', title: 'Visit', requirements: [] }),
      )
      .run();
    await db
      .prepare("UPDATE review_settings SET fee='16.00',repeat_fee=NULL,currency='USD'")
      .run();

    const post = (path: string, body: unknown) =>
      runtime.dispatchFetch(origin + path, {
        method: 'POST',
        headers: {
          Origin: origin,
          Cookie: 'vc_session=' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    await post('/api/policies/accept', { accepted: { cookies: '1', terms: '1' } });
    const quote = await availableQuote({ DB: db } as Env, planId, 'staff');
    const seedOrder = (id: string) =>
      db
        .prepare(
          "INSERT INTO service_orders(id,plan_id,user_id,mode,service,offer_id,quote,selection,expires,created) VALUES(?,?,'card-user','sandbox','staff','staff',?,'{}',?,?)",
        )
        .bind(id, planId, JSON.stringify(quote), Date.now() + 60000, Date.now())
        .run();
    const services = '/api/plans/' + planId + '/services';
    await seedOrder('save-card-order');
    const hosted = await post(services, {
      action: 'pay',
      id: 'save-card-order',
      accepted: true,
      payment: 'hosted-save',
    });
    assert.equal(hosted.status, 200, await hosted.text());
    assert.equal(requests[1].body.save_payment_method, true);
    assert.deepEqual(requests[1].body.customer, { customer_id: 'cust_saved_card' });
    await db
      .prepare("UPDATE service_orders SET state='expired' WHERE id='save-card-order'")
      .run();

    await seedOrder('reuse-card-order');
    for (let attempt = 0; attempt < 2; attempt++) {
      const payment = await post(services, {
        action: 'pay',
        id: 'reuse-card-order',
        accepted: true,
        payment: 'card',
      });
      assert.equal(payment.status, 200, await payment.text());
    }
    const charges = requests.filter((request) => request.path === '/v1/charges');
    assert.equal(charges.length, 1);
    assert.equal(charges[0].key, charges[0].body.reference);
    assert.equal(charges[0].body.amount, '16.00');
    assert.equal(charges[0].body.customer, 'cust_saved_card');
    const state = () =>
      db
        .prepare("SELECT state FROM service_orders WHERE id='reuse-card-order'")
        .first<string>('state');
    assert.equal(await state(), 'checkout');

    paymentSearchReady = false;
    await db
      .prepare("UPDATE service_orders SET expires=? WHERE id='reuse-card-order'")
      .bind(Date.now() - 1000)
      .run();
    const recheck = await post(services, {
      action: 'pay',
      id: 'reuse-card-order',
      accepted: true,
      payment: 'card',
    });
    assert.equal(recheck.status, 200, await recheck.text());
    assert.equal(await state(), 'checkout');
    assert.equal(
      requests.filter((request) => request.path === '/v1/charges').length,
      1,
    );

    const event = JSON.stringify({
      id: 'evt_fixture_card_paid',
      type: 'collection.succeeded',
      created_at: new Date().toISOString(),
      data: {
        charge_id: 'ch_saved_card',
        status: 'SUCCEEDED',
        amount: '24000.00',
        currency: 'NGN',
      },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret)
      .update(timestamp + '.' + event)
      .digest('hex');
    const settled = await runtime.dispatchFetch(origin + '/api/webhooks/bachs', {
      method: 'POST',
      headers: { 'X-Bachs-Signature-V2': 't=' + timestamp + ',v1=' + signature },
      body: event,
    });
    assert.equal(settled.status, 200);
    for (let index = 0; index < 50 && (await state()) === 'checkout'; index++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.match((await state()) ?? '', /^(paid|staff_queue)$/);
  } finally {
    await runtime.dispose();
  }
});
