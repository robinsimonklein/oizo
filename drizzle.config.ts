import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  out: './server/database/migrations',
  schema: './server/database/schema.ts',
  dialect: 'sqlite',
  dbCredentials: {
    // Same variable and same default as `runtimeConfig.dbFileName` in `nuxt.config.ts`.
    url: process.env.OIZO_DB_FILE_NAME || './.data/db.sqlite',
  },
});
