import { defineVitestProject } from '@nuxt/test-utils/config';
import { defineConfig } from 'vitest/config';

// Displayed hours depend on the time zone: the same everywhere for tests.
process.env.TZ = 'Europe/Paris';

export default defineConfig({
  test: {
    projects: [
      {
        // Server and shared logic, without Nuxt: temporary SQLite database, simulated Frigate and model.
        test: {
          name: 'unit',
          environment: 'node',
          include: ['test/unit/**/*.test.ts'],
          globalSetup: ['test/setup/schema.ts'],
          setupFiles: ['test/setup/server.ts'],
        },
      },
      // Components, in the app's environment.
      await defineVitestProject({
        test: { name: 'nuxt', environment: 'nuxt', include: ['test/nuxt/**/*.test.ts'] },
      }),
    ],
  },
});
