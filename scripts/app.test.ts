import { deliverMilestones } from '@/routes/api/analytics/helpers/index.ts';
import { migratePathwayImages } from '@/routes/api/pathways/helpers/images.ts';
import settings from '@config';
import { encodeCBOR } from '@levischuck/tiny-cbor';
import { requireValue } from '@shared/http-error.ts';
import { type Env } from '@workers/env.ts';
import { Response } from 'miniflare';
import assert from 'node:assert/strict';
import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { prepareTestCatalogue, startLocal } from './runtime.ts';

const hash = (value: import('node:crypto').BinaryLike) =>
  createHash('sha256').update(value).digest();

const base64 = (value: string | Uint8Array) =>
  (typeof value === 'string' ? Buffer.from(value) : Buffer.from(value)).toString(
    'base64url',
  );

function authenticator(origin: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const { x, y } = publicKey.export({ format: 'jwk' });
  assert.ok(x && y);
  const key = new Map<number, number | Buffer>([
    [1, 2],
    [3, -7],
    [-1, 1],
    [-2, Buffer.from(x, 'base64url')],
    [-3, Buffer.from(y, 'base64url')],
  ]);
  const rp = hash(new URL(origin).hostname);
  const credential = randomBytes(32);
  const id = base64(credential);
  const identity = { id, rawId: id, type: 'public-key', clientExtensionResults: {} };
  let counter = 0;
  function client(type: string, challenge: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }
  return {
    id,
    key: base64(encodeCBOR(key)),
    login(challenge: string) {
      const encodedCounter = Buffer.alloc(4);
      encodedCounter.writeUInt32BE(++counter);
      const data = Buffer.concat([rp, Buffer.from([0x05]), encodedCounter]);
      const clientData = client('webauthn.get', challenge);
      const signature = sign(
        'sha256',
        Buffer.concat([data, hash(clientData)]),
        privateKey,
      );
      return {
        ...identity,
        response: {
          authenticatorData: base64(data),
          clientDataJSON: base64(clientData),
          signature: base64(signature),
        },
      };
    },
  };
}

test(
  'Discovery, verified accounts, applications, regional billing, and staff workflows',
  { timeout: 60_000 },
  async (t) => {
    const tracked: { event: string; properties: Record<string, string> }[] = [];
    let sentEmail: { text: string; html?: string; to?: string[] } | undefined;
    let orderId = ''; // Filled by the checkout provider mock.
    let providerStatus = 'active';
    let failLookup = false;
    let googleEmail: string;
    let googleNonce: string;
    let googleHostedDomain: string | undefined;
    const googleKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const customer = { customer_id: 'cust_test' };
    const outboundService = async (
      request: Pick<
        Request,
        'url' | 'headers' | 'json' | 'text' | 'method' | 'arrayBuffer'
      >,
    ) => {
      const url = new URL(request.url);
      if (url.hostname === 'api-eu.mixpanel.com') {
        tracked.push(...(await request.json()));
        return Response.json({ status: 1 });
      }
      if (url.hostname === 'www.apertium.org') {
        const params = new URLSearchParams(await request.text());
        return Response.json({
          responseData: {
            translatedText: params
              .get('q')
              ?.replace('Permiso de estudio', 'Study permit')
              .replace('Fuente oficial', 'Official source'),
          },
        });
      }
      if (url.hostname === 'openrouter.ai') {
        if (url.pathname.endsWith('/models/user'))
          return Response.json({
            data: [
              {
                id: '~openai/gpt-luna-latest',
                name: 'Test model',
                architecture: { output_modalities: ['text'] },
              },
            ],
          });
        const query = await request.json();
        assert.equal(query.tools[0].type, 'openrouter:web_search');
        const source = 'https://authority.example/permit';
        const proof = {
          source,
          reason: 'Explicit in the official index.',
          confidence: 89,
        };
        const result = JSON.parse(query.input).purpose
          ? {
              language: 'es',
              routes: [
                { title: 'Permiso de estudio', ...proof, reason: 'Fuente oficial' },
              ],
              more: false,
            }
          : JSON.parse(query.input).section === 'Source and publication'
            ? {
                fields: {
                  source: { value: source, ...proof },
                  source_published_on: { value: '2020-01-01', ...proof },
                },
              }
            : {
                fields: {
                  passport_countries: { value: ['NG', 'GH'], ...proof },
                  summary: { value: 'Supported statement', ...proof },
                  timing: {
                    value: 'Unverified',
                    ...proof,
                    source: 'https://other.example',
                  },
                },
                steps: [
                  {
                    label: 'Gather passport',
                    detail: 'Provide your passport.',
                    document: true,
                    documentTag: 'passport',
                    ...proof,
                  },
                  {
                    label: 'Book appointment',
                    detail: 'Choose a date.',
                    passport_countries: ['GH'],
                    document: false,
                    ...proof,
                  },
                ],
              };
        return Response.json({
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text:
                    'Here are the cited results.\n\n```json\n' +
                    JSON.stringify(result) +
                    '\n```',
                  annotations: [{ type: 'url_citation', url: source }],
                },
              ],
            },
          ],
        });
      }
      if (url.hostname === 'api.resend.com') {
        sentEmail = await request.json();
        return Response.json({ id: 'email-test' });
      }
      if (url.hostname === 'www.googleapis.com')
        return Response.json({
          keys: [
            {
              ...googleKeys.publicKey.export({ format: 'jwk' }),
              kid: 'test',
              alg: 'RS256',
            },
          ],
        });
      if (url.hostname === 'lh3.googleusercontent.com')
        return new Response(new Uint8Array([255, 216, 255, 217]), {
          headers: { 'Content-Type': 'image/jpeg' },
        });
      if (url.hostname === 'oauth2.googleapis.com') {
        const header = base64(JSON.stringify({ kid: 'test', alg: 'RS256' }));
        const payload = base64(
          JSON.stringify({
            sub: 'google-123',
            name: 'Alex Morgan',
            picture: 'https://lh3.googleusercontent.com/test-avatar',
            email: googleEmail,
            email_verified: true,
            hd: googleHostedDomain,
            nonce: googleNonce,
            iss: 'https://accounts.google.com',
            aud: 'test-client',
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + 600,
          }),
        );
        const token = header + '.' + payload;
        return Response.json({
          id_token:
            token +
            '.' +
            base64(sign('SHA256', Buffer.from(token), googleKeys.privateKey)),
        });
      }
      assert.equal(url.hostname, 'sandbox-api.bachs.io');
      if (url.pathname === '/v1/refunds')
        return Response.json({ refund_id: 'refund_test' });
      if (url.pathname === '/v1/products')
        return Response.json({ product_id: 'prod_test' });
      if (url.pathname === '/v1/checkout-sessions') {
        const input = await request.json();
        if (input.metadata.vc_service_order) {
          assert.ok(input.pricing.amount);
          return Response.json({
            checkout_id: 'chk_' + input.metadata.vc_service_order,
            checkout_url: 'https://example.test/service',
          });
        }
        orderId = input.metadata.vc_order_id;
        assert.equal(input.billing_currency, 'USD');
        return Response.json({
          checkout_id: 'chk_test',
          checkout_url: 'https://example.test/pay',
        });
      }
      if (url.pathname === '/v1/checkout-sessions/chk_test')
        return Response.json({
          customer,
          currency: 'USD',
          amount: '9.00',
          status: 'completed',
          payment_status: 'succeeded',
          charge: { subscription_id: 'sub_test' },
          metadata: { vc_order_id: orderId },
        });
      if (url.pathname === '/v1/subscriptions/sub_test' && failLookup)
        return Response.json({}, { status: 503 });
      if (url.pathname === '/v1/subscriptions/sub_test')
        return Response.json({
          customer,
          currency: 'USD',
          amount: '9.00',
          status: providerStatus,
          metadata: { vc_order_id: orderId },
        });
      if (url.pathname.endsWith('/portal-sessions'))
        return Response.json({ portal_url: 'https://example.test/manage' });
      throw new Error('Unexpected provider request ' + url.pathname);
    };
    const runtime = startLocal({
      bindings: {
        MIXPANEL_PROJECT_TOKEN: 'analytics-test',
        OPENROUTER_API_KEY: 'test-only',
        RESEND_API_KEY: 'mock-email',
        RESEND_FROM_EMAIL: 'test@example.com',
        GOOGLE_CLIENT_ID: 'test-client',
        GOOGLE_CLIENT_SECRET: 'mock',
        OPAIGE_API_KEY: 'test-key',
        BACHS_API_KEY: 'sk_sandbox_test',
        BACHS_WEBHOOK_SECRET: 'test-secret',
      },
      outboundService,
    });
    t.after(() => runtime.dispose());
    const origin = (await runtime.ready).origin;
    const database = await prepareTestCatalogue(runtime);

    function browser() {
      const cookies = new Map();
      async function call(
        path: string,
        {
          method = 'GET',
          data,
          headers,
          file,
          status = 200,
        }: {
          method?: string;
          data?: unknown;
          headers?: Record<string, string>;
          file?: string | Uint8Array<ArrayBuffer>;
          status?: number;
        } = {},
      ): Promise<any> {
        const requestHeaders = new Headers(headers);
        if (method !== 'GET' && !requestHeaders.has('Origin'))
          requestHeaders.set('Origin', origin);
        if (cookies.size)
          requestHeaders.set(
            'Cookie',
            Array.from(cookies, ([name, value]) => name + '=' + value).join('; '),
          );
        if (data !== undefined) requestHeaders.set('Content-Type', 'application/json');
        const response = await runtime.dispatchFetch(origin + path, {
          cf: { country: 'US' },
          method,
          headers: Object.fromEntries(requestHeaders),
          body: file ?? (data === undefined ? undefined : JSON.stringify(data)),
        });
        for (const header of response.headers.getSetCookie()) {
          const [pair] = header.split(';');
          const offset = pair.indexOf('=');
          cookies.set(pair.slice(0, offset), pair.slice(offset + 1));
        }
        const value = response.headers.get('Content-Type')?.includes('application/json')
          ? await response.json()
          : await response.text();
        assert.equal(response.status, status, JSON.stringify(value));
        return value;
      }
      return { call, cookies };
    }

    const member = browser();
    const staff = browser();
    const invitee = browser();
    async function accept(client: ReturnType<typeof browser>) {
      const { policies } = await client.call('/api/session');
      await client.call('/api/policies/accept', {
        method: 'POST',
        data: { accepted: policies.versions },
      });
    }
    async function login(client: ReturnType<typeof browser>, email: string) {
      await client.call('/api/auth/email/start', { method: 'POST', data: { email } });
      const code = requireValue(sentEmail, 'Expected an email delivery.').text.match(
        /\b\d{6}\b/,
      )?.[0];
      await client.call('/api/auth/email/verify', { method: 'POST', data: { code } });
      await client.call('/api/auth/email/verify', {
        method: 'POST',
        data: { code },
        status: 400,
      });
      await accept(client);
      return (await client.call('/api/session')).user;
    }
    assert.equal((await member.call('/api/health')).ok, true);
    const home = await runtime.dispatchFetch(origin + '/');
    assert.match(await home.text(), /VisaCompass/);
    assert.match(
      requireValue(
        home.headers.get('Content-Security-Policy'),
        'Missing Content-Security-Policy header.',
      ),
      /(?:^|; )font-src 'self'(?:;|$)/,
    );
    for (const family of ['montagu-slab', 'instrument-sans']) {
      const font = await runtime.dispatchFetch(origin + '/fonts/' + family + '.woff2');
      assert.equal(font.headers.get('Content-Type'), 'font/woff2');
      assert.equal(
        Buffer.from(await font.arrayBuffer()).toString('ascii', 0, 4),
        'wOF2',
      );
    }
    assert.equal((await member.call('/api/pathways')).length, 5);
    await member.call('/api/admin/pathways', { status: 401 });
    const cards = await member.call('/api/pathways');
    assert.ok(
      cards.every(
        (card: import('@shared/types.ts').PathwayCard) =>
          !('requirements' in card) && !('source' in card),
      ),
    );
    const directoryResponse = await runtime.dispatchFetch(origin + '/api/pathways');
    const directoryTag = directoryResponse.headers.get('ETag');
    assert.ok(directoryTag);
    assert.equal(
      (
        await runtime.dispatchFetch(origin + '/api/pathways', {
          headers: { 'If-None-Match': directoryTag },
        })
      ).status,
      304,
    );
    assert.equal(
      (
        await runtime.dispatchFetch(origin + '/api/pathways', {
          headers: { 'If-None-Match': 'W/' + directoryTag },
        })
      ).status,
      304,
    );
    const ids = [
      'canada-study',
      ...cards
        .map((c: { id: string }) => c.id)
        .filter((id: string) => id !== 'canada-study'),
    ];
    const open = (client: ReturnType<typeof browser>, id: string, status = 200) =>
      client.call('/api/pathways/' + id + '/open', { method: 'POST', status });
    await open(member, ids[3]);
    const notices = (await member.call('/api/session')).policies;
    assert.deepEqual(notices.pending, ['cookies', 'terms']);
    const partial = await member.call('/api/policies/accept', {
      method: 'POST',
      data: { accepted: { cookies: notices.versions.cookies } },
    });
    assert.deepEqual(partial.pending, ['terms']);
    await open(member, ids[3]);
    await accept(member);
    await open(member, ids[3]);
    await open(member, ids[3]);
    await open(member, ids[4]);
    assert.equal((await open(member, ids[0])).pathway.id, ids[0]);
    const memberUser = await login(member, 'member@example.com');
    const staffUser = await login(staff, 'joshuabenseth@gmail.com');
    const quizGuest = browser();
    await quizGuest.call('/api/profile', { status: 401 });
    const passportUpload = {
      method: 'PUT',
      file: '%PDF-1.7 sample passport',
      headers: { 'Content-Type': 'application/pdf', 'X-Filename': 'passport.pdf' },
      status: 201,
    };
    await member.call('/api/profile/passports/NG', { method: 'PUT', status: 415 });
    const uploadedPassport = await member.call(
      '/api/profile/passports/NG',
      passportUpload,
    );
    await member.call('/api/profile/passports/NG', { ...passportUpload, status: 409 });
    const canadianPassport = await member.call(
      '/api/profile/passports/CA',
      passportUpload,
    );
    await staff.call('/api/documents/' + uploadedPassport.id, { status: 404 });
    assert.equal(
      await member.call('/api/documents/' + uploadedPassport.id),
      passportUpload.file,
    );
    await member.call('/api/profile/passports/ZZ', { method: 'PUT', status: 400 });
    const profile = await member.call('/api/profile');
    assert.deepEqual(profile.passports, ['CA', 'NG']);
    assert.ok(
      profile.suggestions.every((row: { country: string }) => row.country !== 'Canada'),
    );
    assert.deepEqual((await staff.call('/api/profile')).passports, []);
    await member.call('/api/profile/passports/CA', { method: 'DELETE' });
    await member.call('/api/documents/' + canadianPassport.id, { method: 'DELETE' });

    const quiz = {
      purpose: 'Study',
      countries: ['CA', 'DE'],
      timing: null as string | null,
      budget: 'unsure',
    };
    await quizGuest.call('/api/admin/welcome-quiz', { status: 401 });
    await member.call('/api/admin/welcome-quiz', { status: 403 });
    await quizGuest.call('/api/welcome-quiz', { method: 'POST', data: quiz });
    await quizGuest.call('/api/welcome-quiz', {
      method: 'POST',
      data: { ...quiz, budget: 'under-250' },
    });
    await quizGuest.call('/api/welcome-quiz', {
      method: 'POST',
      data: { ...quiz, countries: ['unsure', 'CA'] },
      status: 400,
    });
    const insights = await staff.call('/api/admin/welcome-quiz');
    assert.equal(insights.total, 1);
    assert.deepEqual(
      insights.totals[1].map((item: { value: string }) => item.value).sort(),
      ['Canada', 'Germany'],
    );
    assert.deepEqual(insights.totals[2], [{ value: 'skipped', n: 1 }]);
    assert.deepEqual(insights.totals[3], [{ value: 'under-250', n: 1 }]);

    assert.deepEqual(await quizGuest.call('/api/welcome-quiz'), {
      ...quiz,
      budget: 'under-250',
    });
    await member.call('/api/welcome-quiz', { method: 'POST', data: quiz });
    const otherDevice = browser();
    otherDevice.cookies.set('vc_session', member.cookies.get('vc_session')!);
    assert.deepEqual(await otherDevice.call('/api/welcome-quiz'), quiz);
    assert.equal(await staff.call('/api/welcome-quiz'), null);

    const invitedMember = await login(invitee, 'invitee@example.com');
    assert.equal(staffUser.role, 'admin');
    await open(member, ids[0]);
    await open(member, ids[1]);
    const race = await Promise.all(
      [2, 3].map(async (n) => {
        return runtime.dispatchFetch(origin + '/api/pathways/' + ids[n] + '/open', {
          method: 'POST',
          headers: {
            Origin: origin,
            Cookie: 'vc_session=' + member.cookies.get('vc_session'),
          },
        });
      }),
    );
    assert.deepEqual(
      race.map((response) => response.status),
      [200, 200],
    );
    assert.equal((await open(member, ids[4])).pathway.id, ids[4]);
    await open(member, ids[0]);
    const history = (await member.call('/api/profile')).history;
    assert.ok(history.some((row: { id: number }) => row.id === ids[1]));
    assert.ok(history.some((row: { id: number }) => row.id === ids[4]));
    assert.equal(history.filter((row: { id: number }) => row.id === ids[0]).length, 1);
    await open(member, ids[4]);
    await member.call('/api/admin/pathways', { status: 403 });
    await member.call('/api/plans', {
      method: 'POST',
      data: { pathwayId: 'canada-study' },
      headers: { Origin: 'https://another.example' },
      status: 403,
    });
    const { id } = await member.call('/api/plans', {
      method: 'POST',
      data: { pathwayId: 'canada-study' },
      status: 201,
    });
    assert.equal(
      (
        await member.call('/api/plans', {
          method: 'POST',
          data: { pathwayId: 'canada-study' },
        })
      ).id,
      id,
    );
    await staff.call('/api/plans/' + id, { status: 404 });
    assert.ok(
      (await member.call('/api/plans/' + id)).documents.some(
        (doc: { id: string; automatic: boolean }) =>
          doc.id === uploadedPassport.id && doc.automatic,
      ),
    );
    await member.call('/api/plans/' + id + '/checks/passport', {
      method: 'PUT',
      data: { complete: true },
    });
    const png = new Uint8Array(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+tm8sAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    const largeImage = png.slice();
    const imageHeader = new DataView(largeImage.buffer);
    imageHeader.setUint32(16, 5_000);
    imageHeader.setUint32(20, 4_000);
    await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      file: largeImage,
      headers: { 'Content-Type': 'image/png', 'X-Filename': 'large.png' },
      status: 413,
    });
    const photo = await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      file: png,
      headers: { 'Content-Type': 'image/png', 'X-Filename': 'scan.png' },
      status: 201,
    });
    const previewPath = '/api/documents/' + photo.id + '?preview=image';
    await staff.call(previewPath, { status: 404 });
    const cookie = Array.from(
      member.cookies,
      ([name, value]) => name + '=' + value,
    ).join('; ');
    const preview = await runtime.dispatchFetch(origin + previewPath, {
      headers: { Cookie: cookie },
    });
    assert.equal(preview.headers.get('Content-Type'), 'image/png');
    assert.equal(preview.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(preview.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
    assert.match(
      requireValue(
        preview.headers.get('Content-Disposition'),
        'Missing Content-Disposition header.',
      ),
      /^inline;/,
    );
    assert.deepEqual(new Uint8Array(await preview.arrayBuffer()), png);
    await member.call('/api/documents/' + photo.id, { method: 'DELETE' });
    assert.equal(
      await (
        await runtime.getR2Bucket('DOCUMENTS')
      ).head(memberUser.id + '/' + photo.id),
      null,
    );
    assert.deepEqual((await member.call('/api/plans/' + id)).completed, ['passport']);

    await member.call('/api/plans', {
      method: 'POST',
      data: { pathwayId: ids[1] },
      status: 402,
    });
    const file = '%PDF-1.7'.padEnd(999999, ' ');
    await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      file: file + ' ',
      headers: { 'Content-Type': 'application/pdf', 'X-Filename': 'large.pdf' },
      status: 413,
    });
    const upload = await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      file,
      headers: { 'Content-Type': 'application/pdf', 'X-Filename': 'test.pdf' },
      status: 201,
    });
    const doc = '/api/documents/' + upload.id;
    assert.equal(await member.call(doc), file);
    await staff.call(doc, { status: 404 });
    const review = '/api/plans/' + id + '/review';
    await member.call(review, { method: 'POST', status: 404 });
    await member.call(doc, { method: 'DELETE' });
    await member.call(doc, { status: 404 });

    const requests = '/api/pathways/canada-study/validation-requests';
    assert.equal(
      (
        await member.call(requests, {
          method: 'POST',
          data: { reason: 'Verify official guidance.' },
          status: 201,
        })
      ).created,
      true,
    );
    assert.equal(
      (await member.call(requests, { method: 'POST', data: {} })).created,
      false,
    );
    const inbox = await staff.call('/api/admin/validation');
    assert.equal(inbox.requests[0].state, 'open');
    const reviewId = inbox.requests[0].id;
    assert.equal((await member.call('/api/my-reviews'))[0].state, 'open');
    assert.deepEqual(await staff.call('/api/my-reviews'), []);
    const poll = await runtime.dispatchFetch(origin + '/api/my-reviews', {
      headers: {
        Cookie: Array.from(member.cookies, ([k, v]) => k + '=' + v).join('; '),
      },
    });
    const reviewTag = poll.headers.get('ETag');
    assert.ok(reviewTag);
    const conditional = { headers: { 'If-None-Match': 'W/' + reviewTag } };
    await member.call('/api/my-reviews', { ...conditional, status: 304 });
    assert.deepEqual(await staff.call('/api/my-reviews', conditional), []);
    await browser().call('/api/my-reviews', { ...conditional, status: 401 });
    await staff.call('/api/admin/validation/' + reviewId, {
      method: 'PUT',
      data: { state: 'reviewing' },
    });
    assert.equal(
      (await member.call('/api/my-reviews', conditional))[0].state,
      'reviewing',
    );
    assert.equal((await member.call('/api/my-reviews'))[0].state, 'reviewing');
    await staff.call('/api/admin/validation/' + inbox.requests[0].id, {
      method: 'PUT',
      data: {
        state: 'resolved',
        note: 'Private staff note',
        reply: 'Checked the official guidance.',
      },
    });
    assert.equal(
      (await staff.call('/api/admin/validation')).requests[0].state,
      'resolved',
    );

    const [outcome] = await member.call('/api/my-reviews');
    assert.equal((await member.call('/api/notifications/count')).unread, 1);
    assert.equal(outcome.seen, 0);
    assert.equal(outcome.reply, 'Checked the official guidance.');
    assert.equal(outcome.staff_note, undefined);
    await staff.call('/api/my-reviews/' + reviewId + '/seen', {
      method: 'POST',
      status: 404,
    });
    await member.call('/api/my-reviews/' + reviewId + '/seen', { method: 'POST' });
    assert.equal((await member.call('/api/my-reviews'))[0].seen, 1);
    assert.equal((await member.call('/api/notifications/count')).unread, 0);
    const directory = '/api/admin/pathways/canada-study';
    const [saved] = (await staff.call('/api/admin/pathways')).filter(
      (pathway: { id: string }) => pathway.id === 'canada-study',
    );
    assert.deepEqual(await staff.call(directory), saved);
    assert.equal(
      (await staff.call('/api/admin/pathways?view=list'))[0].requirements,
      undefined,
    );
    await member.call(directory, { status: 403 });

    await staff.call(directory, {
      method: 'PUT',
      data: {
        ...saved,
        passport_countries: ['NG', 'GH'],
        requirements: [
          ...saved.requirements,
          {
            id: 'local-step',
            label: 'Local step',
            detail: 'Use local office.',
            document: false,
            passport_countries: ['GH'],
          },
        ],
        summary: 'Updated example',
        note: 'New source guidance',
        ai_enabled: true,
      },
    });
    assert.ok(
      !(await staff.call('/api/profile')).suggestions.some(
        (row: { id: string }) => row.id === 'canada-study',
      ),
    );
    await staff.call('/api/profile/passports/NG', passportUpload);
    const [suggested] = (await staff.call('/api/profile')).suggestions;
    assert.equal(suggested.id, 'canada-study');
    assert.equal(suggested.passport_match, 1);
    const editedCards = await member.call('/api/pathways', {
      headers: { 'If-None-Match': directoryTag },
    });
    assert.equal(
      editedCards.find((card: { id: string }) => card.id === 'canada-study').summary,
      'Updated example',
    );
    const [notification] = await member.call('/api/updates');
    assert.equal((await member.call('/api/notifications/count')).unread, 1);
    assert.equal(notification.note, 'New source guidance');
    await member.call('/api/updates/' + notification.id + '/seen', { method: 'POST' });
    assert.equal((await member.call('/api/updates'))[0].seen, 1);
    assert.equal((await member.call('/api/notifications/count')).unread, 0);
    await invitee.call('/api/plans', {
      method: 'POST',
      data: { pathwayId: 'canada-study' },
      status: 400,
    });
    const scopedPlan = await invitee.call('/api/plans', {
      method: 'POST',
      data: { pathwayId: 'canada-study', passport: 'GH' },
      status: 201,
    });
    const scopedDetail = await invitee.call('/api/plans/' + scopedPlan.id);
    assert.ok(
      scopedDetail.pathway.requirements.some(
        (step: { id: string }) => step.id === 'local-step',
      ),
    );
    assert.ok(
      scopedDetail.pathway.requirements.some(
        (step: { id: string }) => step.id === 'passport',
      ),
    );
    assert.deepEqual(
      editedCards.find((card: { id: string }) => card.id === 'canada-study')
        .passport_countries,
      ['GH', 'NG'],
    );
    await member.call('/api/plans/' + id + '/refresh', { method: 'POST', status: 400 });
    await member.call('/api/plans/' + id + '/refresh', {
      method: 'POST',
      data: { passport: 'US' },
      status: 400,
    });
    await member.call('/api/plans/' + id + '/refresh', {
      method: 'POST',
      data: { passport: 'NG' },
    });
    const refreshed = await member.call('/api/plans/' + id);
    assert.equal(refreshed.pathway.application_passport, 'NG');
    assert.ok(
      !refreshed.pathway.requirements.some(
        (step: { id: string }) => step.id === 'local-step',
      ),
    );
    await member.call('/api/plans/' + id + '/checks/local-step', {
      method: 'PUT',
      data: { complete: true },
      status: 404,
    });
    assert.deepEqual((await member.call('/api/plans/' + id)).completed, ['passport']);
    await staff.call(directory + '/human-review', { method: 'POST' });
    await staff.call(directory + '/validate', { method: 'POST', status: 404 });

    await staff.call(directory + '/archive', { method: 'POST' });
    await staff.call(directory + '/restore', { method: 'POST' });
    assert.equal(
      (await staff.call('/api/admin/pathways')).find(
        (item: { id: string }) => item.id === 'canada-study',
      ).published,
      false,
    );
    const franceVisible = async () =>
      (await member.call('/api/pathways')).some(
        (p: { country_code: string }) => p.country_code === 'FR',
      );
    assert.equal(await franceVisible(), false);
    assert.ok(
      (await staff.call('/api/admin/countries')).some(
        (c: { code: string }) => c.code === 'FR',
      ),
    );
    const frenchPathway = {
      ...saved,
      country_code: 'FR',
      id: 'fr-study',
      published: false,
    };
    const cardImage = Buffer.from(
      '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAQABAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A/Tyiiivnz6A//9k=',
      'base64',
    );
    await staff.call('/api/admin/pathways', {
      method: 'POST',
      data: { ...frenchPathway, card_image: cardImage.toString('base64') },
      status: 201,
    });
    assert.equal(await franceVisible(), false);
    await staff.call('/api/admin/pathways/fr-study', {
      method: 'PUT',
      data: { ...frenchPathway, revision: 1, published: true, note: 'Published' },
    });
    assert.equal(await franceVisible(), true);
    const frenchCard = (await member.call('/api/pathways')).find(
      (p: { id: string }) => p.id === 'fr-study',
    );
    const picture = await runtime.dispatchFetch(
      origin + '/pathway-images/' + frenchCard.image_id + '.jpg',
    );
    assert.equal(picture.headers.get('Content-Type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await picture.arrayBuffer()), cardImage);
    assert.equal(
      await database
        .prepare('SELECT length(content) AS bytes FROM pathway_images WHERE id=?')
        .bind(frenchCard.image_id)
        .first('bytes'),
      0,
    );
    const bucket = await runtime.getR2Bucket('DOCUMENTS');
    assert.deepEqual(
      Buffer.from(
        await requireValue(
          await bucket.get('pathway-images/' + frenchCard.image_id + '.jpg'),
          'Missing uploaded image.',
        ).arrayBuffer(),
      ),
      cardImage,
    );
    const legacyImageId = '1'.repeat(64);
    await database
      .prepare('INSERT INTO pathway_images VALUES (?,?)')
      .bind(legacyImageId, new Uint8Array(cardImage))
      .run();
    const legacyPicture = await runtime.dispatchFetch(
      origin + '/pathway-images/' + legacyImageId + '.jpg',
    );
    assert.deepEqual(Buffer.from(await legacyPicture.arrayBuffer()), cardImage);
    await migratePathwayImages({ DB: database, DOCUMENTS: bucket });
    assert.equal(
      await database
        .prepare('SELECT length(content) AS bytes FROM pathway_images WHERE id=?')
        .bind(legacyImageId)
        .first('bytes'),
      0,
    );
    assert.deepEqual(
      Buffer.from(
        await requireValue(
          await bucket.get('pathway-images/' + legacyImageId + '.jpg'),
          'Missing migrated image.',
        ).arrayBuffer(),
      ),
      cardImage,
    );

    await staff.call('/api/admin/pathways/fr-study/archive', { method: 'POST' });
    assert.equal(await franceVisible(), false);

    const generatedPathway = {
      ...frenchPathway,
      id: undefined,
      title: 'Study Abroad',
      facts: { fee_amount: 0, fee_currency: 'EUR', work: 'Conditional' },
    };
    const generated = await Promise.all(
      [1, 2].map(() =>
        staff.call('/api/admin/pathways', {
          method: 'POST',
          data: generatedPathway,
          status: 201,
        }),
      ),
    );
    assert.equal(new Set(generated.map((p) => p.id)).size, 2);
    assert.ok(generated.some((p) => p.id === 'study-abroad'));
    const stored = (await staff.call('/api/admin/pathways')).find(
      (p: { id: string }) => p.id === generated[0].id,
    );
    assert.deepEqual(stored.facts, generatedPathway.facts);
    await staff.call('/api/admin/pathways', {
      method: 'POST',
      data: { ...generatedPathway, facts: { fee_amount: 150 } },
      status: 400,
    });

    const invitation = await staff.call('/api/admin/invites', {
      method: 'POST',
      data: { email: 'invitee@example.com', pages: ['statistics'] },
      status: 201,
    });
    assert.equal(invitation.sent, true);
    assert.deepEqual(requireValue(sentEmail, 'Expected an email delivery.').to, [
      'invitee@example.com',
    ]);
    const [pendingInvitation] = (await staff.call('/api/admin/invites')).invites;
    assert.deepEqual(pendingInvitation.pages, ['statistics']);
    const changeInvite = '/api/admin/invites/' + pendingInvitation.id;
    await staff.call(changeInvite, { method: 'PUT', data: { pages: ['validation'] } });
    const token = requireValue(sentEmail, 'Expected an email delivery.').text.match(
      /invite\/([0-9a-f]{64})/,
    )?.[1];
    await member.call('/api/auth/invitation', {
      method: 'POST',
      data: { token },
      status: 410,
    });
    await invitee.call('/api/auth/invitation', { method: 'POST', data: { token } });
    assert.equal((await invitee.call('/api/session')).user.role, 'admin');
    assert.equal(
      (await staff.call('/api/admin/invites')).invites[0].redeemed_by,
      invitedMember.id,
    );
    await invitee.call('/api/admin/team', { status: 403 });
    await invitee.call('/api/admin/team', {
      method: 'POST',
      data: { email: 'delegate@example.org' },
      status: 403,
    });
    const roster = await staff.call('/api/admin/team');
    const owner = roster.find((row: { owner: number }) => row.owner);
    const delegate = roster.find(
      (row: { email: string }) => row.email === 'invitee@example.com',
    );
    await staff.call(changeInvite, {
      method: 'PUT',
      data: { pages: ['statistics'] },
      status: 409,
    });
    assert.deepEqual((await invitee.call('/api/session')).user.staffPages, [
      'validation',
    ]);
    await invitee.call('/api/admin/validation');
    for (const endpoint of [
      'statistics',
      'support',
      'billing/prices',
      'research/job',
      'pathways',
      'welcome-quiz',
    ]) {
      await invitee.call('/api/admin/' + endpoint, { status: 403 });
    }
    await staff.call('/api/admin/team/' + delegate.id, {
      method: 'PUT',
      data: { pages: ['team', 'insights'] },
    });
    await invitee.call('/api/admin/welcome-quiz');
    await invitee.call('/api/admin/validation', { status: 403 });
    await invitee.call('/api/admin/team');
    await invitee.call('/api/admin/team/' + delegate.id, {
      method: 'PUT',
      data: { pages: ['billing'] },
      status: 403,
    });
    await invitee.call('/api/admin/invites', { status: 403 });
    await staff.call('/api/admin/team/' + delegate.id, {
      method: 'PUT',
      data: { pages: ['unknown'] },
      status: 400,
    });
    await staff.call('/api/admin/team/' + owner.id, {
      method: 'PUT',
      data: { pages: [] },
      status: 409,
    });
    await staff.call('/api/admin/team/' + owner.id, { method: 'DELETE', status: 409 });
    await staff.call('/api/admin/team/' + delegate.id, { method: 'DELETE' });
    await invitee.call('/api/admin/pathways', { status: 403 });
    await invitee.call('/api/auth/invitation', {
      method: 'POST',
      data: { token },
      status: 410,
    });
    await staff.call('/api/admin/team', {
      method: 'POST',
      data: { email: 'INVITEE@example.com', pages: ['research'] },
      status: 201,
    });
    assert.equal((await invitee.call('/api/session')).user.role, 'admin');

    const salesPath = '/api/admin/billing/review-sales';
    await member.call(salesPath, { status: 403 });
    assert.deepEqual(await staff.call(salesPath), { mode: 'sandbox', sales: [] });
    const pricePath = '/api/admin/billing/prices';
    const reviewSettings = '/api/admin/billing/review-settings';
    for (const caller of [member, invitee]) {
      await caller.call(reviewSettings, {
        method: 'PUT',
        data: { fee: '19.00', currency: 'USD' },
        status: 403,
      });
    }
    const publish = (countries: string, currency: string, amount: string) =>
      staff.call(pricePath, {
        method: 'POST',
        data: { countries, currency, amount },
        status: 201,
      });
    const { id: priceId } = await publish('*', 'USD', '9');
    await publish('NG', 'NGN', '12000');
    assert.equal(
      (await staff.call('/api/admin/billing/preview?country=NG')).price.currency,
      'NGN',
    );
    await publish('CA', 'USD', '8');
    assert.equal(
      (await staff.call('/api/admin/billing/preview?country=CA')).price.amount,
      '8.00',
    );
    await member.call(pricePath, { status: 403 });
    const checkoutRequest = { priceId, intent: 'prepare/' + ids[1] };
    const handoff = await member.call('/api/billing/checkout.data', {
      method: 'POST',
      data: { ...checkoutRequest, redirectToCheckout: true },
      status: 202,
    });
    assert.match(handoff, /"redirect","https:\/\/example\.test\/pay","status",303/);
    assert.deepEqual(
      await member.call('/api/billing/checkout', {
        method: 'POST',
        data: checkoutRequest,
      }),
      { url: 'https://example.test/pay' },
    );
    assert.equal((await member.call('/api/billing/status')).paid, false);
    const through = Date.now() + 86400000;
    const invoice = {
      invoice_id: 'inv_test',
      subscription: { subscription_id: 'sub_test' },
      customer,
      status: 'paid',
      amount_paid: '9.00',
      amount_remaining: '0.00',
      currency: 'USD',
      period_start: new Date().toISOString(),
      period_end: new Date(through).toISOString(),
    };
    async function event(
      eventId: string,
      type: string,
      data: unknown,
      { age = 0, wrong = false, status = 200, wait = true } = {},
    ) {
      const payload = JSON.stringify({
        id: eventId,
        type,
        data,
        created_at: new Date().toISOString(),
      });
      const ts = Math.floor(Date.now() / 1000) - age;
      const signature = createHmac('sha256', wrong ? 'wrong' : 'test-secret')
        .update(ts + '.' + payload)
        .digest('hex');
      const response = await runtime.dispatchFetch(origin + '/api/webhooks/bachs', {
        method: 'POST',
        headers: { 'X-Bachs-Signature-V2': 't=' + ts + ',v1=' + signature },
        body: payload,
      });
      assert.equal(response.status, status);
      if (status === 200 && wait) {
        for (let i = 0; i < 40; i++) {
          if (
            (
              await database
                .prepare('SELECT done FROM billing_events WHERE id=?')
                .bind(eventId)
                .first()
            )?.done
          )
            return;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        assert.fail('Webhook was not processed: ' + eventId);
      }
    }
    await event('invalid', 'invoice.paid', invoice, { wrong: true, status: 401 });
    await event('old', 'invoice.paid', invoice, { age: 600, status: 401 });
    failLookup = true;
    await event('retry', 'invoice.paid', invoice, { wait: false });
    for (let i = 0; i < 40; i++) {
      if (
        (
          await database
            .prepare("SELECT attempts,retry_at FROM billing_events WHERE id='retry'")
            .first()
        )?.attempts
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal((await member.call('/api/billing/status')).paid, false);
    failLookup = false;
    await database
      .prepare("UPDATE billing_events SET retry_at=0 WHERE id='retry'")
      .run();
    await event('retry', 'invoice.paid', invoice);
    await event('paid', 'invoice.paid', invoice);
    await event('paid', 'invoice.paid', invoice);
    await event('checkout', 'checkout.completed', { checkout_id: 'chk_test' });
    assert.equal(
      (await member.call('/api/billing/status?order=' + orderId)).order.paid_until,
      through,
    );
    const delivery = t.mock.method(
      globalThis,
      'fetch',
      (url: string | URL, init: RequestInit) => outboundService(new Request(url, init)),
    );
    try {
      const analytics = {
        DB: database,
        MIXPANEL_PROJECT_TOKEN: 'analytics-test',
      } as unknown as Env;
      await deliverMilestones(analytics);
      await deliverMilestones(analytics);
    } finally {
      delivery.mock.restore();
    }
    const milestones = tracked.filter(
      (row) => row.properties.$user_id === memberUser.id,
    );
    assert.deepEqual(milestones.map((row) => row.event).sort(), [
      'Account Created',
      'Application Started',
      'First Preparation Step Completed',
      'Paid Subscription Started',
    ]);
    assert.equal(
      requireValue(
        milestones.find((row) => row.event === 'First Preparation Step Completed'),
        'Missing checklist milestone.',
      ).properties.action,
      'checklist',
    );
    assert.equal(
      requireValue(
        milestones.find((row) => row.event === 'Application Started'),
        'Missing application milestone.',
      ).properties.pathway_id,
      'canada-study',
    );
    await member.call('/api/billing/portal', { method: 'POST' });
    await member.call('/api/billing/checkout', {
      method: 'POST',
      data: { priceId, intent: 'plans' },
      status: 409,
    });
    await publish('*', 'USD', '12');
    await open(member, ids[2]);
    const second = await member.call('/api/plans', {
      method: 'POST',
      data: { pathwayId: ids[1] },
      status: 201,
    });
    providerStatus = 'past_due';
    await event('failed', 'invoice.payment_failed', invoice);
    assert.equal((await member.call('/api/billing/status')).paid, true);
    providerStatus = 'canceled';
    await event('canceled', 'customer.subscription.deleted', {
      subscription_id: 'sub_test',
    });
    await database.prepare('UPDATE billing_orders SET paid_until=0').run();
    assert.equal((await member.call('/api/plans/' + second.id)).editable, false);
    await member.call('/api/plans/' + id + '/choose', { method: 'POST' });
    assert.equal((await member.call('/api/plans/' + id)).editable, true);
    assert.equal((await member.call('/api/plans/' + second.id)).editable, false);

    await member.call('/api/admin/statistics', { status: 403 });
    await member.call('/api/admin/research/models', { status: 403 });
    assert.ok((await staff.call('/api/admin/statistics')).accounts >= 3);
    assert.equal(
      (await staff.call('/api/admin/research/models')).models[0].id,
      '~openai/gpt-luna-latest',
    );
    const preference = { method: 'PUT', data: { model: '~openai/gpt-luna-latest' } };
    await member.call('/api/admin/research/preference', { ...preference, status: 403 });
    await staff.call('/api/admin/research/preference', preference);
    assert.equal(
      (await staff.call('/api/admin/research/models')).preferred,
      '~openai/gpt-luna-latest',
    );
    assert.equal((await invitee.call('/api/admin/research/models')).preferred, null);
    const discovery = await staff.call('/api/admin/research/discover', {
      method: 'POST',
      data: { country: 'CA', model: '~openai/gpt-luna-latest', category: 'Study' },
    });
    assert.equal(discovery.routes[0].title, 'Study permit');
    assert.equal(discovery.routes[0].reason, 'Official source');
    const proposal = await staff.call('/api/admin/research/detail', {
      method: 'POST',
      data: { country: 'CA', model: '~openai/gpt-luna-latest', ...discovery.routes[0] },
    });
    assert.equal(proposal.proofs.summary.confidence, 89);
    assert.deepEqual(proposal.values.passport_countries, ['GH', 'NG']);
    assert.deepEqual(
      proposal.values.requirements.map(
        (s: { passport_countries: string[] }) => s.passport_countries,
      ),
      [[], ['GH']],
    );
    assert.equal(proposal.values.timing, undefined);
    assert.deepEqual(
      proposal.values.requirements.map(
        (s: { document: boolean; documentTag: string }) => [s.document, s.documentTag],
      ),
      [
        [true, 'passport'],
        [false, null],
      ],
    );
    const sectionQuery = {
      country: 'CA',
      model: '~openai/gpt-luna-latest',
      ...discovery.routes[0],
    };
    for (const section of ['checklist', 'overview', 'publication']) {
      const result = await staff.call('/api/admin/research/detail', {
        method: 'POST',
        data: { ...sectionQuery, section },
      });
      assert.equal(
        Boolean(result.values.requirements?.length),
        section === 'checklist',
      );
      assert.equal(Boolean(result.values.summary), section === 'overview');
      if (section === 'publication') {
        assert.equal(result.values.reviewed_on, new Date().toISOString().slice(0, 10));
        assert.equal(result.proofs.source_published_on.original, '2020-01-01');
      }
    }
    const attachment = await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      file,
      headers: { 'Content-Type': 'application/pdf', 'X-Filename': 'sample.pdf' },
      status: 201,
    });
    const passport = await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      file,
      headers: {
        'Content-Type': 'application/pdf',
        'X-Filename': 'passport.pdf',
        'X-Document-Tag': 'passport',
      },
      status: 201,
    });
    assert.ok(
      (await member.call('/api/plans/' + second.id)).documents.some(
        (doc: { automatic: boolean; id: string }) =>
          doc.automatic && doc.id === passport.id,
      ),
    );
    const support = '/api/plans/' + id + '/support';
    const desk = '/api/admin/support';
    await member.call('/api/admin/providers', { status: 403 });
    const saveProvider = (data: unknown) =>
      staff.call('/api/admin/providers', { method: 'POST', data });
    assert.equal((await staff.call('/api/admin/providers')).providers.length, 5);
    await saveProvider({
      action: 'default',
      service: 'filing',
      mode: 'percent',
      markup: '20',
      currency: 'USD',
    });
    const filingOffer = {
      action: 'offer',
      service: 'filing',
      pathway_id: 'uk-visitor',
      route: 'uk-visitor',
      currency: 'USD',
      supplier: '10',
      government: '100',
      expires: '2099-01-01',
      enabled: false,
      cost_reference: 'test rate card',
    };
    await saveProvider(filingOffer);
    assert.equal(
      (await staff.call('/api/admin/providers')).offers[0].price.total,
      '112.00',
    );
    await saveProvider({ ...filingOffer, markup_mode: 'flat', markup: '5' });
    assert.equal(
      (await staff.call('/api/admin/providers')).offers[0].price.total,
      '115.00',
    );
    await saveProvider(filingOffer);
    await saveProvider({
      action: 'provider',
      id: 'opaige',
      enabled: true,
      ttl_days: 2,
    });
    await staff.call('/api/admin/providers', {
      method: 'POST',
      data: { ...filingOffer, service: 'review' },
      status: 400,
    });
    await staff.call(desk + '/settings', {
      method: 'PUT',
      data: { fee: '20000', repeatFee: '21000', currency: 'NGN' },
      status: 400,
    });
    await staff.call(desk + '/settings', {
      method: 'PUT',
      data: { fee: '20000', repeatFee: '8000', currency: 'NGN' },
    });
    await saveProvider({
      action: 'provider',
      id: 'opaige',
      enabled: false,
      ttl_days: 2,
    });
    assert.deepEqual((await open(quizGuest, 'uk-visitor')).review, {
      currency: 'NGN',
      total: '20000.00',
      recheck: '8000.00',
    });
    const matches = await member.call('/api/profile/matches', {
      method: 'PUT',
      data: { residence: 'NG', age: 30, dependants: 1 },
    });
    assert.equal(matches.answers.dependants, 1);
    assert.ok(matches.matches.length);
    assert.equal((await member.call(support)).terms.allowance, undefined);
    await member.call(support, {
      method: 'POST',
      data: { kind: 'review', files: [passport.id], quote: 'free' },
      status: 409,
    });
    await staff.call(desk + '/settings', {
      method: 'PUT',
      data: { fee: '15', currency: 'USD' },
    });
    const services = '/api/plans/' + id + '/services';
    const requestReview = {
      action: 'quote',
      offer: 'staff',
      files: [passport.id],
      consent: true,
    };
    const old = await member.call(services, {
      method: 'POST',
      data: requestReview,
      status: 201,
    });
    await member.call(services, {
      method: 'POST',
      data: { action: 'pay', id: old.id, accepted: true },
    });
    await staff.call(desk + '/settings', {
      method: 'PUT',
      data: { fee: '16', currency: 'USD' },
    });
    await member.call(services, {
      method: 'POST',
      data: { action: 'pay', id: old.id, accepted: true },
    });
    await member.call(services, {
      method: 'POST',
      data: { action: 'cancel', id: old.id },
    });
    await member.call(services, {
      method: 'POST',
      data: { action: 'pay', id: old.id, accepted: true },
      status: 409,
    });
    const paidEvent = (order: { id: string }, amount: string) => ({
      checkout_id: 'chk_' + order.id,
      charge_id: 'charge_' + order.id,
      currency: 'USD',
      amount,
      status: 'SUCCEEDED',
    });
    await event('old-service', 'collection.succeeded', paidEvent(old, '15.00'));
    assert.equal(
      (
        await database
          .prepare('SELECT count(*) n FROM service_refunds WHERE order_id=?')
          .bind(old.id)
          .first()
      )?.n,
      1,
    );
    await event('old-payment-refund-failed', 'refund.failed', {
      charge_id: 'charge_' + old.id,
      reference: 'vc-refund-charge_' + old.id,
    });
    assert.equal(
      (await member.call(services)).orders.find((o: { id: string }) => o.id === old.id)
        .state,
      'refund_failed',
    );
    await event('old-payment-refund-paid', 'refund.paid', {
      charge_id: 'charge_' + old.id,
      reference: 'vc-refund-charge_' + old.id,
    });
    const short = await member.call(services, {
      method: 'POST',
      data: requestReview,
      status: 201,
    });
    await member.call(services, {
      method: 'POST',
      data: { action: 'pay', id: short.id, accepted: true },
    });
    await event('short-payment', 'collection.succeeded', {
      ...paidEvent(short, '12.00'),
      status: 'ACCEPTED',
    });
    assert.equal((await member.call(support)).reviews.length, 0);
    const { id: reviewKey } = await member.call(services, {
      method: 'POST',
      data: requestReview,
      status: 201,
    });
    const assigned = desk + '/reviews/' + reviewKey;
    await member.call(services, {
      method: 'POST',
      data: { action: 'pay', id: reviewKey, accepted: true },
    });
    await event(
      'service-paid',
      'collection.succeeded',
      paidEvent({ id: reviewKey }, '16.00'),
    );
    await event(
      'service-paid-repeat',
      'collection.succeeded',
      paidEvent({ id: reviewKey }, '16.00'),
    );
    for (let i = 0; i < 60 && !(await member.call(support)).reviews.length; i++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal((await member.call(support)).reviews[0].state, 'queued');
    const jobPath = assigned + '/jobs';
    const jobRequest = { method: 'POST', data: { provider: 'opaige' } };
    await member.call(jobPath, { ...jobRequest, status: 403 });
    await staff.call(jobPath, { ...jobRequest, status: 409 });
    assert.equal((await staff.call(desk)).reviews[0].jobs.length, 0);
    assert.equal((await member.call(support)).reviews[0].jobs, undefined);
    assert.ok(
      (await member.call(support)).reviews[0].files[0].items.some(
        (item: { id: string }) => item.id === 'passport',
      ),
    );
    await member.call('/api/plans/' + id, { method: 'DELETE', status: 409 });
    await member.call(assigned + '/' + passport.id, { status: 403 });
    await staff.call(assigned + '/' + uploadedPassport.id, { status: 404 });
    assert.equal(await staff.call(assigned + '/' + passport.id), file);
    await staff.call(assigned + '/' + attachment.id, { status: 404 });
    await staff.call(assigned, {
      method: 'PUT',
      data: { received: true },
      status: 409,
    });
    await staff.call(assigned, {
      method: 'PUT',
      data: { feedback: { [passport.id]: 'Check expiry before booking.' } },
    });
    assert.equal(
      (await member.call(support)).reviews[0].feedback[passport.id],
      'Check expiry before booking.',
    );
    await member.call(support, {
      method: 'POST',
      data: { kind: 'enquiry', message: 'Help with submission' },
    });
    await staff.call(desk + '/enquiries/' + id, {
      method: 'PUT',
      data: { reply: 'We will check availability.' },
    });
    assert.equal(
      (await member.call(support)).enquiry.reply,
      'We will check availability.',
    );
    const planEndpoint = '/api/plans/' + id;
    const { support: combinedSupport, ...combinedPlan } = await member.call(
      planEndpoint + '?include=support',
    );
    assert.deepEqual(combinedSupport, await member.call(support));
    assert.deepEqual(combinedPlan, await member.call(planEndpoint));
    await staff.call(planEndpoint + '?include=support', { status: 404 });

    assert.deepEqual((await staff.call(desk)).usage, { total: 1 });
    const notePath = '/api/plans/' + id + '/notes/passport';
    await member.call(notePath, { method: 'PUT', data: { note: 'Check expiry' } });
    assert.equal(
      (await member.call('/api/plans/' + id)).notes.passport,
      'Check expiry',
    );
    assert.equal(
      (await member.call('/api/plans/' + second.id)).notes.passport,
      undefined,
    );
    const generalPath = '/api/plans/' + id + '/notes';
    await member.call(generalPath, {
      method: 'PUT',
      data: { note: 'Ask about deadlines' },
    });
    assert.equal((await member.call('/api/plans/' + id)).note, 'Ask about deadlines');
    assert.equal((await member.call('/api/plans/' + second.id)).note, '');
    await staff.call(generalPath, {
      method: 'PUT',
      data: { note: 'Other user' },
      status: 404,
    });
    await member.call(generalPath, { method: 'PUT', data: { note: '' } });
    assert.equal(
      (await member.call('/api/plans/' + id)).notes.passport,
      'Check expiry',
    );
    await staff.call(notePath, {
      method: 'PUT',
      data: { note: 'Other user' },
      status: 404,
    });
    await member.call('/api/plans/' + id + '/documents/passport', {
      method: 'POST',
      data: { documentId: passport.id },
    });
    await staff.call('/api/plans/' + id, { method: 'DELETE' });
    await member.call('/api/plans/' + id);
    await member.call('/api/plans/' + id, { method: 'DELETE', status: 409 });
    await member.call(planEndpoint);
    assert.equal(await member.call('/api/documents/' + passport.id), file);
    assert.equal((await staff.call(salesPath)).sales[0].gross, 16);
    await member.call('/api/plans/' + second.id, { method: 'DELETE' });
    await member.call('/api/plans/' + second.id, { status: 404 });

    // Recover an old credential without opening passkey registration for new users.
    const legacy = browser();
    const device = authenticator(origin);
    await database
      .prepare("INSERT INTO users(id,name,email) VALUES('legacy','Legacy','')")
      .run();
    await database
      .prepare("INSERT INTO passkey_accounts VALUES('old','legacy',?,?,0)")
      .bind(device.id, device.key)
      .run();
    await legacy.call('/api/auth/email/start', {
      method: 'POST',
      data: { email: 'expired@example.test' },
    });
    const expiredCode = requireValue(
      sentEmail,
      'Expected an email delivery.',
    ).text.match(/\b\d{6}\b/)?.[0];
    await database
      .prepare("UPDATE auth_challenges SET expires_at=0 WHERE kind='verified-email'")
      .run();
    await legacy.call('/api/auth/email/verify', {
      method: 'POST',
      data: { code: expiredCode },
      status: 400,
    });
    const options = await legacy.call('/api/auth/legacy/options', {
      method: 'POST',
      data: { handle: 'old' },
    });
    await legacy.call('/api/auth/legacy/verify', {
      method: 'POST',
      data: device.login(options.challenge),
    });
    assert.equal((await login(legacy, 'recovered@example.com')).id, 'legacy');

    googleEmail = 'member@example.com';
    const googleSignIn = async () => {
      const start = await runtime.dispatchFetch(origin + '/api/auth/google', {
        redirect: 'manual',
      });
      const consent = new URL(
        requireValue(start.headers.get('Location'), 'Missing Location header.'),
      );
      googleNonce = requireValue(
        consent.searchParams.get('nonce'),
        'Missing Google nonce.',
      );
      return runtime.dispatchFetch(
        origin +
          '/api/auth/google/callback?code=mock&state=' +
          consent.searchParams.get('state'),
        {
          redirect: 'manual',
          headers: { Cookie: start.headers.getSetCookie()[0].split(';')[0] },
        },
      );
    };
    const emailRequired = await googleSignIn();
    assert.equal(emailRequired.headers.get('Location'), '/sign-in?auth=email-required');
    assert.ok(
      emailRequired.headers
        .getSetCookie()
        .every((cookie) => !cookie.startsWith('vc_session=')),
    );
    // A Workspace address can resolve to the same account as its email code.
    googleHostedDomain = 'example.com';
    const callback = await googleSignIn();
    assert.equal(callback.headers.get('Location'), '/resume');
    const googleSession = await runtime.dispatchFetch(origin + '/api/session', {
      headers: {
        Cookie: callback.headers
          .getSetCookie()
          .map((h) => h.split(';')[0])
          .join('; '),
      },
    });
    const signedIn = (await googleSession.json()) as {
      user: { id: string; name: string };
    };
    assert.equal(signedIn.user.id, memberUser.id);
    assert.equal(signedIn.user.name, 'Alex Morgan');
    const oldGoogleSession = 'old-google-session'.padEnd(43, 'a');
    await database
      .prepare('INSERT INTO sessions(digest,user_id,expires_at) VALUES(?,?,?)')
      .bind(
        createHash('sha256').update(oldGoogleSession).digest('base64url'),
        memberUser.id,
        Date.now() + 3600000,
      )
      .run();
    const oldSessionProfile = await runtime.dispatchFetch(origin + '/api/profile', {
      headers: { Cookie: 'vc_session=' + oldGoogleSession },
    });
    assert.equal(oldSessionProfile.status, 401);
    assert.equal((await member.call('/api/profile')).photo, '/api/profile/photo');
    assert.equal(
      await member.call('/api/profile/photo'),
      Buffer.from([255, 216, 255, 217]).toString(),
    );
    await quizGuest.call('/api/profile/photo', { status: 401 });
    await member.call('/api/profile', {
      method: 'PATCH',
      data: { name: 'Chosen name', photo: 'YQ==' },
      status: 415,
    });
    assert.equal((await member.call('/api/profile')).name, 'Alex Morgan');
    const avatarJpeg = Buffer.from(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8Af3//2Q==',
      'base64',
    );
    await member.call('/api/profile', {
      method: 'PATCH',
      data: {
        name: 'Chosen name',
        photo: avatarJpeg.toString('base64'),
      },
    });
    const avatar = await database
      .prepare('SELECT object_key FROM member_avatars WHERE user_id=?')
      .bind(memberUser.id)
      .first<{ object_key: string }>();
    assert.ok(avatar);
    assert.ok(await (await runtime.getR2Bucket('DOCUMENTS')).head(avatar.object_key));
    assert.equal(
      await database.prepare('SELECT count(*) AS n FROM profile_photos').first('n'),
      0,
    );
    assert.equal((await member.call('/api/profile')).name, 'Chosen name');
    assert.equal((await member.call('/api/profile')).photo, '/api/profile/photo');
    assert.equal(await member.call('/api/profile/photo'), avatarJpeg.toString());
    const directoryPath = '/api/admin/users';
    const profilePath = directoryPath + '/' + memberUser.id;
    await quizGuest.call(directoryPath, { status: 401 });
    await member.call(profilePath, { status: 403 });
    await invitee.call(profilePath + '/photo', { status: 403 });
    const staffEntry = (await staff.call('/api/admin/team')).find(
      (row: { email: string }) => row.email === 'invitee@example.com',
    );
    await staff.call('/api/admin/team/' + staffEntry.id, {
      method: 'PUT',
      data: { pages: ['users'] },
    });
    const match = await invitee.call(
      directoryPath +
        '?q=CHOSEN&passport=NG&role=Member&applications=Started&subscription=Free',
    );
    assert.deepEqual(
      match.users.map((row: { id: string }) => row.id),
      [memberUser.id],
    );
    assert.deepEqual(
      (await invitee.call(directoryPath + '?q=Chosen&passport=GB')).users,
      [],
    );
    const officerView = (await invitee.call(profilePath)).identity;
    assert.equal(officerView.name, 'Chosen name');
    assert.deepEqual(officerView.passports, ['NG']);
    assert.equal(officerView.google_sub, undefined);
    assert.equal(await invitee.call(profilePath + '/photo'), avatarJpeg.toString());
    for (const section of [
      'applications',
      'documents',
      'activity',
      'billing',
      'support',
      'notices',
    ]) {
      const history = await invitee.call(profilePath + '/' + section);
      assert.ok(
        Array.isArray(history.records) && history.records.length <= 25,
        section,
      );
    }
    await invitee.call(profilePath + '/missing', { status: 404 });
    await invitee.call(directoryPath + '/missing', { status: 404 });
    await invitee.call(directoryPath + '?page=-1', { status: 400 });
    await database
      .prepare(
        `WITH RECURSIVE seq(i) AS (VALUES (1) UNION ALL SELECT i+1 FROM seq WHERE i<26)
      INSERT INTO users(id,email,name) SELECT 'dir-'||i,'','Directory sample' FROM seq`,
      )
      .run();
    const firstPage = await invitee.call(directoryPath + '?q=Directory%20sample');
    const nextPage = await invitee.call(directoryPath + '?q=Directory%20sample&page=2');
    assert.equal(firstPage.more, true);
    assert.equal(firstPage.users.length, 25);
    assert.equal(nextPage.users.length, 1);
    assert.ok(
      !firstPage.users.some((row: { id: number }) => row.id === nextPage.users[0].id),
    );
    await staff.call('/api/admin/team/' + staffEntry.id, {
      method: 'PUT',
      data: { pages: [] },
    });
    for (const endpoint of [
      directoryPath,
      profilePath,
      profilePath + '/documents',
      profilePath + '/photo',
    ]) {
      await invitee.call(endpoint, { status: 403 });
    }
    const log = '/api/admin/actions';
    await quizGuest.call(log, { status: 401 });
    await member.call(log, { status: 403 });
    await invitee.call(log, { status: 403 });
    await invitee.call(log + '/administrators', { status: 403 });
    await staff.call('/api/admin/team/' + staffEntry.id, {
      method: 'PUT',
      data: { pages: ['actions'] },
    });
    const teamLog = await invitee.call(log + '?module=team&actor=' + staffUser.id);
    assert.ok(
      teamLog.items.some(
        (row: { action: string; target: string; status: number }) =>
          row.action === 'Change staff page access' &&
          row.target === String(staffEntry.id) &&
          row.status === 200,
      ),
    );
    assert.ok(
      teamLog.items.every(
        (row: { module: string; actor_id: string }) =>
          row.module === 'team' && row.actor_id === staffUser.id,
      ),
    );
    assert.ok(
      (await invitee.call(log + '/administrators')).some(
        (row: { actor_id: string }) => row.actor_id === invitedMember.id,
      ),
    );
    await invitee.call(log + '?older=00', { status: 400 });
    await database
      .prepare(
        `WITH RECURSIVE seq(i) AS (VALUES (1) UNION ALL SELECT i+1 FROM seq WHERE i<28)
      INSERT INTO admin_actions(actor_id,actor_email,module,action,target,status)
      SELECT 'audit-sample','audit@example.com','validation','Update validation request',i,200 FROM seq`,
      )
      .run();
    const filtered = log + '?actor=audit-sample&module=validation';
    const recent = await invitee.call(filtered);
    const older = await invitee.call(filtered + '&older=' + recent.older);
    assert.equal(recent.items.length, 25);
    assert.equal(older.items.length, 3);
    assert.equal(older.older, null);
    assert.ok(recent.items.at(-1).id > older.items[0].id);
    assert.deepEqual(
      (await invitee.call(filtered + '&newer=' + older.newer)).items,
      recent.items,
    );
    await staff.call('/api/profile/photo', { status: 404 });
  },
);

test('production sign-in uses the configured custom domain', async () => {
  const origin = 'https://visacompass.app';
  assert.equal(settings.origin, origin);
  const deployment = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
  const appOrigin = deployment.vars.APP_ORIGIN;
  assert.equal(appOrigin, origin);
  const runtime = startLocal({
    bindings: {
      APP_ORIGIN: appOrigin,
      GOOGLE_CLIENT_ID: 'test-client',
      GOOGLE_CLIENT_SECRET: 'test-secret',
    },
  });
  try {
    await prepareTestCatalogue(runtime);
    const start = await runtime.dispatchFetch(origin + '/api/auth/google', {
      redirect: 'manual',
    });
    assert.equal(start.status, 303);
    const location = new URL(
      requireValue(start.headers.get('Location'), 'Missing Location header.'),
    );
    assert.equal(location.origin, 'https://accounts.google.com');
    assert.equal(
      location.searchParams.get('redirect_uri'),
      origin + '/api/auth/google/callback',
    );
    const cookie = requireValue(
      start.headers.get('Set-Cookie'),
      'Missing auth flow cookie.',
    );
    assert.match(cookie, /^__Host-vc-flow=/);
    assert.match(cookie, /; Secure(?:;|$)/);
    const wrongHost = await runtime.dispatchFetch(
      'https://old.example/api/auth/google',
      { redirect: 'manual' },
    );
    assert.equal(wrongHost.status, 400);
  } finally {
    await runtime.dispose();
  }
});
