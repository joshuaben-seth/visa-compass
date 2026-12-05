import { cloudflare } from '@cloudflare/vite-plugin';
import { reactRouter } from '@react-router/dev/vite';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: {
      '@migrations': fileURLToPath(new URL('./migrations', import.meta.url)),
      '@': fileURLToPath(new URL('./app', import.meta.url)),
      '@db': fileURLToPath(new URL('./app/db', import.meta.url)),
      '@shared': fileURLToPath(new URL('./app/shared', import.meta.url)),
      '@workers': fileURLToPath(new URL('./workers', import.meta.url)),
      '@config': fileURLToPath(new URL('./cloudflare.deploy.json', import.meta.url)),
    },
  },
  plugins: [
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      persistState: { path: process.env.LOCAL_STATE_DIR || '.wrangler/state' },
    }),
    reactRouter(),
  ],
  server: { host: '127.0.0.1', port: 8788 },
});
