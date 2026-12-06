import { quote } from '@/routes/api/billing/helpers/subscriptions.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { prepareLocal, startLocal } from './runtime.ts';

test('regional offers show published local prices independently of checkout support', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    await db.batch([
      db.prepare(
        "INSERT INTO billing_prices(id,currency,amount) VALUES('global-fixture','USD','2.00'),('nigeria-fixture','NGN','1200.00')",
      ),
      db.prepare(
        "INSERT INTO billing_markets(country,price_id) VALUES('*','global-fixture'),('NG','nigeria-fixture')",
      ),
    ]);
    const env = { DB: db } as Env;
    assert.equal((await quote(env, 'NG'))?.amount, '1200.00');
    assert.equal((await quote(env, ' ng '))?.currency, 'NGN');
    for (const country of ['GB', undefined, 'XX', '']) {
      assert.equal((await quote(env, country))?.id, 'global-fixture');
    }
    const token = 'regional-price-fixture'.padEnd(43, 'a');
    await db
      .prepare(
        "INSERT INTO users(id,email,name) VALUES('pricing-member','pricing@example.test','Pricing Member')",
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
    const origin = (await runtime.ready).origin;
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
    for (const path of ['/api/billing/status', '/api/billing/status.data']) {
      const response = await runtime.dispatchFetch(origin + path, {
        headers,
        cf: { country: 'NG' },
      });
      assert.equal(response.status, 200);
      assert.match(await response.text(), /1200.00/);
    }
    const profile = await runtime.dispatchFetch(origin + '/profile', {
      headers,
      cf: { country: 'NG' },
    });
    assert.equal(profile.status, 200);
    assert.match(await profile.text(), /1200.00/);
    const response = await runtime.dispatchFetch(origin + '/api/billing/status', {
      headers,
      cf: { country: 'GB' },
    });
    const body = (await response.json()) as { price: { id: string } };
    assert.equal(body.price.id, 'global-fixture');
    const checkout = await runtime.dispatchFetch(origin + '/api/billing/checkout', {
      method: 'POST',
      headers,
      cf: { country: 'NG' },
      body: JSON.stringify({ priceId: 'nigeria-fixture' }),
    });
    assert.equal(checkout.status, 503);
    assert.match(await checkout.text(), /NGN/);
    assert.equal(
      await db.prepare('SELECT count(*) AS n FROM billing_orders').first('n'),
      0,
    );
  } finally {
    await runtime.dispose();
  }
});

test('staff edit and unpublish country prices without changing subscribed prices', async () => {
  const runtime = startLocal();
  try {
    const db = await prepareLocal(runtime);
    const env = { DB: db } as Env;
    const origin = (await runtime.ready).origin;
    const email = await db
      .prepare('SELECT email FROM backoffice_admins WHERE owner=1')
      .first<string>('email');
    assert.ok(email);
    const token = 'billing-editor-fixture'.padEnd(43, 'a');
    await db
      .prepare('INSERT INTO users(id,email,name) VALUES(?,?,?)')
      .bind('billing-owner', email, 'Billing Owner')
      .run();
    await db
      .prepare(
        'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES(?,?,?,?)',
      )
      .bind(
        createHash('sha256').update(token).digest('base64url'),
        'billing-owner',
        Date.now() + 3600000,
        email,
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
    await db.batch([
      db.prepare(
        "INSERT INTO billing_prices(id,currency,amount) VALUES('global','USD','2.00'),('shared','NGN','1200.00')",
      ),
      db.prepare(
        "INSERT INTO billing_markets(country,price_id) VALUES('*','global'),('NG','shared'),('GH','shared')",
      ),
      db
        .prepare(
          "INSERT INTO billing_orders(id,mode,user_id,price_id,intent,state,status,paid_until,created) VALUES('existing','sandbox','billing-owner','shared','plans','complete','active',?,?)",
        )
        .bind(Date.now() + 86400000, Date.now()),
    ]);
    const path = origin + '/api/admin/billing/prices';
    const edit = {
      countries: 'NG',
      currency: 'NGN',
      amount: '1500',
      expectedPriceId: 'shared',
    };
    const edited = await runtime.dispatchFetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(edit),
    });
    assert.equal(edited.status, 201);
    const updated = (await edited.json()) as { id: string };
    assert.equal((await quote(env, 'NG'))?.amount, '1500.00');
    assert.equal((await quote(env, 'GH'))?.id, 'shared');
    const stale = await runtime.dispatchFetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(edit),
    });
    assert.equal(stale.status, 409);
    assert.equal(
      await db.prepare('SELECT count(*) AS n FROM billing_prices').first('n'),
      3,
    );
    const invalid = await runtime.dispatchFetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...edit, expectedPriceId: updated.id, amount: '0' }),
    });
    assert.equal(invalid.status, 400);
    const removed = await runtime.dispatchFetch(path, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ country: 'NG', priceId: updated.id }),
    });
    assert.equal(removed.status, 200);
    assert.equal((await quote(env, 'NG'))?.id, 'global');
    const again = await runtime.dispatchFetch(path, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ country: 'NG', priceId: updated.id }),
    });
    assert.equal(again.status, 409);
    const global = await runtime.dispatchFetch(path, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ country: '*', priceId: 'global' }),
    });
    assert.equal(global.status, 200);
    assert.equal(await quote(env, 'NG'), null);
    assert.equal((await quote(env, 'GH'))?.id, 'shared');
    const localOnly = await runtime.dispatchFetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        countries: 'GH',
        currency: 'GHS',
        amount: '20',
        expectedPriceId: 'shared',
      }),
    });
    assert.equal(localOnly.status, 201);
    assert.equal((await quote(env, 'GH'))?.currency, 'GHS');
    assert.equal(
      await db
        .prepare("SELECT price_id FROM billing_orders WHERE id='existing'")
        .first('price_id'),
      'shared',
    );
    assert.equal(
      await db
        .prepare("SELECT amount FROM billing_prices WHERE id='shared'")
        .first('amount'),
      '1200.00',
    );
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
    const guest = await runtime.dispatchFetch(path, {
      method: 'DELETE',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ country: 'GH', priceId: 'shared' }),
    });
    assert.equal(guest.status, 401);
  } finally {
    await runtime.dispose();
  }
});
