import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

const paths = (await readdir('build/client', { recursive: true })).filter(
  (path) =>
    !path.startsWith('.') &&
    !path.startsWith('flags/') &&
    /\.(?:js|css|woff2|png|svg|webmanifest)$/.test(path),
);

const buildId = createHash('sha256');

for (const path of paths)
  buildId.update(path).update(await readFile('build/client/' + path));

const sw = await build({
  entryPoints: ['app/service-worker.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  define: { __ASSET_PATHS__: JSON.stringify(paths.map((path) => '/' + path)) },
});

await writeFile(
  'build/client/sw.js',
  sw.outputFiles[0].text.replace('BUILD_ID', buildId.digest('hex').slice(0, 16)),
);
