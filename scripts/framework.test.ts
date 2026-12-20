import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareLocal, startLocal } from './runtime.ts';

test('framework pages render directly, retain session identity and return real HTTP statuses', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    await db.prepare("INSERT INTO enabled_countries(code) VALUES ('CA')").run();
    const home = await runtime.dispatchFetch(origin + '/');
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /VisaCompass/);
    assert.match(html, /What would you like to do abroad/);
    assert.doesNotMatch(html, /src="\/app\.js"/);
    assert.match(home.headers.get('Content-Security-Policy') ?? '', /'nonce-[^']+'/);
    for (const [path, title] of [
      ['/sign-in', 'Sign in'],
      ['/sign-in?auth=email-required', 'Use an email code to verify this address'],
      ['/plans', 'Applications'],
      ['/profile', 'Sign in to see your profile'],
      ['/admin/users', 'Backoffice sign-in'],
    ]) {
      const response = await runtime.dispatchFetch(origin + path);
      assert.equal(response.status, 200, path);
      assert.ok((await response.text()).includes(title), path);
    }
    const missing = await runtime.dispatchFetch(origin + '/does-not-exist');
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /Page unavailable/);
    const visitor = '00000000-0000-4000-8000-000000000005';
    const detail = await runtime.dispatchFetch(origin + '/pathway/canada-study', {
      headers: { Cookie: 'vc-visitor=' + visitor },
    });
    assert.equal(detail.status, 200);
    assert.match(await detail.text(), /Study Permit/);
    assert.equal(
      await db
        .prepare('SELECT count(*) FROM pathway_views WHERE viewer=?')
        .bind('guest:' + visitor)
        .first<number>('count(*)'),
      0,
    );
    const policyAction = await runtime.dispatchFetch(
      origin + '/api/policies/accept.data',
      {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          Cookie: 'vc-visitor=' + visitor,
        },
        body: JSON.stringify({ accepted: { cookies: '1' } }),
      },
    );
    assert.equal(policyAction.status, 200);
    assert.doesNotMatch(await policyAction.text(), /This action was not found/);
    assert.equal(
      await db
        .prepare(
          "SELECT count(*) FROM policy_acceptances WHERE subject=? AND policy='cookies'",
        )
        .bind('visitor:' + visitor)
        .first<number>('count(*)'),
      1,
    );
    const token = 'a'.repeat(43);
    const digest = createHash('sha256').update(token).digest('base64url');
    await db
      .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
      .bind('framework-member', 'framework@example.test', 'Framework Member')
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(digest, 'framework-member', Date.now() + 3600000, 'framework@example.test')
      .run();
    const profile = await runtime.dispatchFetch(origin + '/profile', {
      headers: { Cookie: 'vc_session=' + token },
    });
    assert.equal(profile.status, 200);
    assert.match(await profile.text(), /Framework Member/);
    const blocked = await runtime.dispatchFetch(origin + '/sign-out', {
      method: 'POST',
      headers: { Origin: 'https://another.example', Cookie: 'vc_session=' + token },
    });
    assert.equal(blocked.status, 400);
  } finally {
    await runtime.dispose();
  }
});

test('member and staff screens render with their route data and framework fetcher actions', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    const owner = await db
      .prepare('SELECT email FROM backoffice_admins WHERE owner=1')
      .first<{ email: string }>();
    assert.ok(owner);
    const token = 'route-render-check'.padEnd(43, 'a');
    await db
      .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
      .bind('route-render-check', owner.email, 'Route Preview')
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'route-render-check',
        Date.now() + 3600000,
        owner.email,
      )
      .run();
    const headers = {
      Cookie: 'vc_session=' + token,
      Origin: origin,
      'Content-Type': 'application/json',
    };
    const policy = await runtime.dispatchFetch(origin + '/api/policies/accept.data', {
      method: 'POST',
      headers,
      body: JSON.stringify({ accepted: { cookies: '1', terms: '1' } }),
    });
    assert.equal(policy.status, 200);
    const crossOriginSettings = await runtime.dispatchFetch(
      origin + '/api/admin/billing/review-settings.data',
      {
        method: 'PUT',
        headers: { ...headers, Origin: 'https://another.example' },
        body: JSON.stringify({ fee: '19.00', currency: 'USD' }),
      },
    );
    assert.equal(crossOriginSettings.status, 400);
    const crossOriginDirectSettings = await runtime.dispatchFetch(
      origin + '/api/admin/billing/review-settings',
      {
        method: 'PUT',
        headers: { ...headers, Origin: 'https://another.example' },
        body: JSON.stringify({ fee: '19.00', currency: 'USD' }),
      },
    );
    assert.equal(crossOriginDirectSettings.status, 403);
    const saveCountries = (codes: string[], suffix = '') =>
      runtime.dispatchFetch(origin + '/api/admin/countries' + suffix, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ codes }),
      });
    const publicList = async (path: string) =>
      (await runtime.dispatchFetch(origin + '/api/' + path)).json();
    const empty = await runtime.dispatchFetch(origin + '/');
    assert.match(await empty.text(), /No destinations are available/);
    assert.deepEqual(await publicList('countries'), []);
    assert.deepEqual(await publicList('pathways'), []);
    assert.equal((await saveCountries(['CA', 'FR'], '.data')).status, 200);
    assert.deepEqual(await publicList('countries'), [
      { code: 'CA', name: 'Canada' },
      { code: 'FR', name: 'France' },
    ]);
    assert.equal((await saveCountries(['ZZ'])).status, 400);
    const cards = await publicList('pathways');
    assert.ok(Array.isArray(cards) && cards.length > 0);
    assert.ok(cards.every((card) => card.country_code === 'CA'));
    assert.equal((await saveCountries([])).status, 200);
    assert.deepEqual(await publicList('pathways'), []);
    const hidden = await runtime.dispatchFetch(
      origin + '/api/pathways/canada-study/open',
      { method: 'POST', headers },
    );
    assert.equal(hidden.status, 404);
    assert.equal((await saveCountries(['CA'])).status, 200);
    const created = await runtime.dispatchFetch(origin + '/api/plans', {
      method: 'POST',
      headers,
      body: JSON.stringify({ pathwayId: 'canada-study' }),
    });
    assert.equal(created.status, 201);
    const createdBody: unknown = await created.json();
    assert.ok(
      createdBody &&
        typeof createdBody === 'object' &&
        'id' in createdBody &&
        typeof createdBody.id === 'string',
    );
    const { id } = createdBody;
    const passportForm = new FormData();
    passportForm.set('country', 'CA');
    passportForm.set(
      'passport-file',
      new File(['%PDF-1.7 fixture'], 'passport.pdf', { type: 'application/pdf' }),
    );
    const uploadPassport = async (form: FormData, cookie?: string) => {
      const url = origin + '/profile.data';
      const request = new Request(url, { method: 'POST', body: form });
      return runtime.dispatchFetch(url, {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': request.headers.get('Content-Type') ?? '',
          ...(cookie && { Cookie: cookie }),
        },
        body: await request.arrayBuffer(),
      });
    };
    assert.equal((await uploadPassport(passportForm)).status, 401);
    const oversized = new FormData();
    oversized.set('country', 'CA');
    oversized.set(
      'passport-file',
      new File([new Uint8Array(10_020_000)], 'large.pdf', { type: 'application/pdf' }),
    );
    assert.equal((await uploadPassport(oversized, headers.Cookie)).status, 413);
    assert.equal((await uploadPassport(passportForm, headers.Cookie)).status, 201);
    for (const path of [
      '/quiz',
      '/plans',
      '/plan/' + id,
      '/documents',
      '/profile',
      '/profile/matches',
      '/notifications',
      '/sign-in',
      '/recover',
      '/about',
      '/terms',
      '/privacy',
      '/cookies',
      '/admin/countries',
      '/admin/pathways',
      '/admin/pathways/new',
      '/admin/pathways/canada-study/edit',
      '/admin/users',
      '/admin/users/route-render-check',
      '/admin/users/route-render-check?section=applications',
      '/admin/team',
      '/admin/billing',
      '/admin/providers',
      '/admin/research',
      '/admin/validation',
      '/admin/support',
      '/admin/statistics',
      '/admin/insights',
      '/admin/actions',
    ]) {
      const response = await runtime.dispatchFetch(origin + path, { headers });
      const html = await response.text();
      assert.equal(response.status, 200, path + ': ' + html.slice(0, 200));
      assert.doesNotMatch(
        html,
        /Unexpected Server Error|Unable to open this page/,
        path,
      );
      assert.match(html, /id="page"/, path);
    }
    for (const [order, mode, state, total] of [
      ['first', 'sandbox', 'complete', '20000.00'],
      ['repeat', 'sandbox', 'complete', '8000.00'],
      ['other-mode', 'live', 'complete', '20000.00'],
      ['returned', 'sandbox', 'refunded', '20000.00'],
    ]) {
      await db
        .prepare(
          "INSERT INTO service_orders(id,user_id,plan_id,mode,service,selection,quote,created,expires,state,charge_id) VALUES(?,'route-render-check',?,?,'staff','{}',?,0,0,?,?)",
        )
        .bind(
          order,
          id,
          mode,
          JSON.stringify({ currency: 'NGN', total, repeat: order === 'repeat' }),
          state,
          order,
        )
        .run();
    }
    const sales = await runtime.dispatchFetch(
      origin + '/api/admin/billing/review-sales',
      { headers },
    );
    assert.deepEqual(await sales.json(), {
      mode: 'sandbox',
      sales: [{ currency: 'NGN', checks: 2, buyers: 1, repeats: 1, gross: 28000 }],
    });
    const note = await runtime.dispatchFetch(
      origin + '/api/plans/' + id + '/notes.data',
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({ note: 'Verified through a framework fetcher.' }),
      },
    );
    assert.equal(note.status, 200);
    assert.equal(
      await db
        .prepare('SELECT note FROM plans WHERE id=?')
        .bind(id)
        .first<string>('note'),
      'Verified through a framework fetcher.',
    );
    const models = await runtime.dispatchFetch(
      origin + '/api/admin/research/models.data',
      { headers },
    );
    assert.equal(models.status, 200);
  } finally {
    await runtime.dispose();
  }
});

test('directory passport filters keep unscoped pathways and respect explicit passport lists', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    await db.prepare("INSERT INTO enabled_countries(code) VALUES ('CA')").run();
    for (const [id, passport] of [
      ['passport-nigeria', 'NG'],
      ['passport-us', 'US'],
    ]) {
      await db
        .prepare(
          `INSERT INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,published,passport_countries)
          SELECT ?,country,country_code,?,category,summary,eligibility,requirements,source,fees,timing,reviewed_on,1,?
          FROM pathways WHERE id='canada-study'`,
        )
        .bind(id, id, JSON.stringify([passport]))
        .run();
    }
    const load = async (search: string) => {
      const page = await runtime.dispatchFetch(origin + '/' + search, {
        headers: { Cookie: 'vc-welcome-quiz=1' },
      });
      assert.equal(page.status, 200);
      return page.text();
    };
    const unfiltered = await load('');
    assert.match(unfiltered, /href="\/pathway\/canada-study"/);
    assert.match(unfiltered, /href="\/pathway\/passport-us"/);

    const nigeria = await load('?passport=NG');
    assert.match(nigeria, /href="\/pathway\/canada-study"/);
    assert.match(nigeria, /href="\/pathway\/passport-nigeria"/);
    assert.doesNotMatch(nigeria, /href="\/pathway\/passport-us"/);

    const ghana = await load('?passport=GH');
    assert.match(ghana, /href="\/pathway\/canada-study"/);
    assert.doesNotMatch(ghana, /No pathways match these filters/);
    assert.doesNotMatch(ghana, /href="\/pathway\/passport-(nigeria|us)"/);

    const us = await load('?passport=US&country=CA&purpose=Study');
    assert.match(us, /href="\/pathway\/canada-study"/);
    assert.match(us, /href="\/pathway\/passport-us"/);
    assert.doesNotMatch(us, /href="\/pathway\/passport-nigeria"/);
  } finally {
    await runtime.dispose();
  }
});

test('pathway fees display the Albanian lek symbol and grouped amount', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    await db.prepare("INSERT INTO enabled_countries(code) VALUES ('CA')").run();
    await db
      .prepare("UPDATE pathways SET facts=? WHERE id='canada-study'")
      .bind(JSON.stringify({ fee_currency: 'ALL', fee_amount: 4500 }))
      .run();
    const response = await runtime.dispatchFetch(origin + '/pathway/canada-study');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Base application fee<\/dt><dd>L\s4,500<\/dd>/);
  } finally {
    await runtime.dispose();
  }
});
