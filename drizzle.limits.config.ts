import { defineConfig } from 'drizzle-kit';
export default defineConfig({
  dialect: 'sqlite',
  schema: './app/db/limits-storage.ts',
  out: './migrations/limits',
});
