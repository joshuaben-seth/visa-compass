import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

// The integration suite runs a single-module bundle in isolated Miniflare instances.
// Production deploys the unmodified framework output through Wrangler.
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

await cp('build/client', 'dist/static', { recursive: true });

await build({
  entryPoints: ['build/server/index.js'],
  outfile: 'dist/worker.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  external: ['cloudflare:workers', 'node:*'],
  minify: true,
  target: 'es2022',
  legalComments: 'inline',
});
