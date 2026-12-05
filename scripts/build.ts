import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { securityHeaders } from '../src/security-headers.ts';
import { build } from 'esbuild';

await mkdir('dist', { recursive: true });
const [client] = (await build({
  external:['/pdf.min.mjs'], entryPoints: ['public/app.ts'], bundle: true, write: false, format: 'esm',
  platform: 'browser', minify: true, legalComments: 'inline', target: 'es2022',
  banner: { js: '/*!\n' + await readFile('node_modules/lucide/LICENSE', 'utf8') + '\n*/' }
})).outputFiles;
export const manifest: Record<string,{hash:string;size:number}> = {};
export const assetFiles = new Map<string,{filename:string;type:string}>();
async function asset(path:string,content:string | Uint8Array,type:string) {
  const bytes = Buffer.from(content);
  const hash = createHash('sha256').update(type).update(bytes).digest('hex').slice(0,32);
  const filename = 'dist/static' + path;
  await mkdir(dirname(filename),{recursive:true});
  await writeFile(filename,bytes);
  manifest[path] = {hash,size:bytes.length};
  assetFiles.set(hash,{filename,type});
}
await asset('/app.js',client.contents,'text/javascript; charset=utf-8');
for (const filename of ['pdf.min.mjs','pdf.worker.min.mjs']) {
  await asset('/'+filename,await readFile('node_modules/pdfjs-dist/legacy/build/'+filename),'text/javascript; charset=utf-8');
}
const staticFiles = [
  ['/index.html', 'index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'styles.css', 'text/css; charset=utf-8'],
  ['/manifest.webmanifest', 'manifest.webmanifest', 'application/manifest+json'],
  ['/icon-192.png', 'icon-192.png', 'image/png'],
  ['/icon-512.png', 'icon-512.png', 'image/png'],
  ['/guide-mark.svg', 'guide-mark.svg', 'image/svg+xml']
];
for (const family of ['montagu-slab', 'instrument-sans']) {
  const font = 'fonts/' + family;
  staticFiles.push(['/' + font + '.woff2', font + '.woff2', 'font/woff2'],
    ['/' + font + '-LICENSE.txt', font + '-LICENSE.txt', 'text/plain; charset=utf-8']);
}
for (const country of ['ca', 'de', 'gb', 'au']) {
  const file = 'prints/' + country + '.webp';
  staticFiles.push(['/' + file, file, 'image/webp']);
}
for (const [path, name, type] of staticFiles) {
  await asset(path,await readFile('public/'+name),type);
}
const buildId = createHash('sha256').update(JSON.stringify(manifest)).digest('hex').slice(0,16);
const sw = await build({entryPoints:['public/sw.ts'],bundle:true,write:false,format:'iife',target:'es2022'});
await asset('/sw.js',sw.outputFiles[0].text.replace('BUILD_ID',buildId),'text/javascript; charset=utf-8');
export const headerRules = '/*\n' + Object.entries(securityHeaders).map(([key,value])=>'  '+key+': '+value).join('\n')+'\n';
await writeFile('dist/static/_headers',headerRules);
await build({
  entryPoints: ['src/index.ts'], outfile: 'dist/worker.js', bundle: true, format: 'esm', platform: 'browser',
  external: ['cloudflare:workers'], minify: true, target: 'es2022', legalComments: 'inline'
});
console.log('Built dist/worker.js');
