import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareLocal, startLocal } from './runtime.ts';

test('framework pages render directly, retain session identity and return real HTTP statuses', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const origin = (await runtime.ready).origin;
    const home = await runtime.dispatchFetch(origin + '/');
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /VisaCompass/);
    assert.match(html, /What would you like to do abroad/);
    assert.doesNotMatch(html, /src="\/app\.js"/);
    assert.match(home.headers.get('Content-Security-Policy') ?? '', /'nonce-[^']+'/);
    for (const [path, title] of [
      ['/sign-in', 'Sign in'],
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
      1,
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
