import settings from '@config';
import { build } from 'esbuild';
import { Miniflare, Response } from 'miniflare';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('provider requests work in Workers and reject redirects without following them', async () => {
  const bundle = await build({
    stdin: {
      contents: `
        import { get } from './app/routes/api/providers/helpers/visa-data-providers/feed-utils.ts';
        import { NomadTerminal } from './app/routes/api/providers/helpers/visa-data-providers/nomad-terminal.ts';
        import { Opaige } from './app/routes/api/providers/helpers/opaige.ts';

        export default {
          async fetch(request, env) {
            const operation = new URL(request.url).pathname;
            const provider = new Opaige({ ...env, OPAIGE_API_KEY: 'test-key' });
            try {
              if (operation === '/catalogue') {
                await get('https://catalogue.example.test/routes', {
                  Authorization: 'Bearer test-key',
                });
              } else if (operation === '/nomad') {
                await new NomadTerminal().page({});
              } else if (operation === '/opaige') {
                await provider.request('/fee-balance');
              } else {
                await provider.review({ id: 'large-file' }, {
                  destination: 'GB', from: 'NG', purpose: 'Visit',
                });
              }
              return Response.json({ ok: true });
            } catch (error) {
              return Response.json({ error: error.message }, { status: 502 });
            }
          },
        };
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    external: ['cloudflare:workers', 'node:*'],
  });
  let upstreamStatus = 200;
  const requested: string[] = [];
  const runtime = new Miniflare({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: settings.compatibilityDate,
    compatibilityFlags: ['nodejs_compat'],
    r2Buckets: ['DOCUMENTS'],
    outboundService: async (request: Pick<Request, 'url' | 'arrayBuffer'>) => {
      // Consume uploads before replying, as the upstream service does.
      await request.arrayBuffer();
      requested.push(request.url);
      const url = new URL(request.url);
      // Return a successful upload-link response so redirects on the PUT are tested.
      if (url.pathname.endsWith('/file-review/uploads'))
        return Response.json({
          upload_url: 'https://uploads.example.test/file',
          upload_id: 'upload',
        });
      if (upstreamStatus !== 200)
        return new Response(null, {
          status: upstreamStatus,
          headers: { Location: 'https://redirected.example.test/secret' },
        });
      if (url.hostname === 'raw.githubusercontent.com') return Response.json([]);
      return Response.json({});
    },
  });
  try {
    const bucket = await runtime.getR2Bucket('DOCUMENTS');
    await bucket.put('review-orders/large-file', new Uint8Array(4_000_001));
    for (const status of [200, 302, 307]) {
      upstreamStatus = status;
      for (const operation of ['catalogue', 'nomad', 'opaige', 'upload']) {
        const response = await runtime.dispatchFetch('http://localhost/' + operation);
        const body = (await response.json()) as { ok?: boolean; error?: string };
        if (status === 200) {
          assert.equal(response.status, 200, operation + ': ' + JSON.stringify(body));
          assert.equal(body.ok, true);
        } else {
          assert.equal(response.status, 502, operation);
          assert.match(
            body.error ?? '',
            operation === 'upload' ? /upload could not be completed/ : /30[27]/,
          );
        }
      }
    }
    assert.ok(requested.some((url) => url.startsWith('https://uploads.example.test/')));
    assert.ok(!requested.some((url) => url.includes('redirected.example.test')));
  } finally {
    await runtime.dispose();
  }
});
