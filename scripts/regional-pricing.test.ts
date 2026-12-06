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
