import settings from '@config';
import { type Env } from '@workers/env.ts';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { prepareDatabase } from './migrations.ts';

const state = process.env.LOCAL_STATE_DIR || '.wrangler/state';

const proxy = await getPlatformProxy<Env>({
  configPath: 'wrangler.jsonc',
  persist: { path: join(state, 'v3') },
  remoteBindings: false,
});

try {
  await prepareDatabase(proxy.env.DB);
} finally {
  await proxy.dispose();
}

const port = process.env.PORT || '8788';

const app = spawn(
  'pnpm',
  ['exec', 'react-router', 'dev', '--host', '127.0.0.1', '--port', port],
  { stdio: 'inherit', env: process.env },
);

let day = new Date().toISOString().slice(0, 10);

const scheduled = setInterval(async () => {
  const today = new Date().toISOString().slice(0, 10);
  const cron = today === day ? settings.billingCron : settings.cleanupCron;
  day = today;
  try {
    await fetch(
      'http://127.0.0.1:' +
        port +
        '/cdn-cgi/handler/scheduled?cron=' +
        encodeURIComponent(cron),
    );
  } catch {
    console.error('Local scheduled work will retry in five minutes.');
  }
}, 300_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => app.kill(signal));

app.once('exit', (code) => {
  clearInterval(scheduled);
  process.exitCode = code ?? 1;
});
