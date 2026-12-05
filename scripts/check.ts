import { readdir, readFile } from 'node:fs/promises';
for (const file of await readdir('public', {recursive:true})) {
  if (file === 'ui.ts' || !/\.(?:ts|html)$/.test(file)) continue;
  if (/<(?:select|datalist)\b/i.test(await readFile('public/' + file,'utf8'))) {
    throw new Error(file + ': use the shared VisaCompass picker.');
  }
}
