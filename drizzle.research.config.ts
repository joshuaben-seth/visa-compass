import { defineConfig } from 'drizzle-kit';
export default defineConfig({
  dialect: 'sqlite',
  schema: './app/db/research-storage.ts',
  out: './migrations/research',
});
