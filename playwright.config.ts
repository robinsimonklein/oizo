import { fileURLToPath } from 'node:url';
import type { ConfigOptions } from '@nuxt/test-utils/playwright';
import { defineConfig, devices } from '@playwright/test';
import { appEnv, POSITION, storageStatePath } from './test/e2e/support/env';

// End-to-end tests: the built application (`pnpm build`) started by @nuxt/test-utils, against a fake Frigate and an
// in-memory MQTT broker (`test/e2e/support/`). Each browser has its own application and database, and goes through the
// same story: setup, then the other files in order, sharing the administrator's session.
const rootDir = fileURLToPath(new URL('.', import.meta.url));

const nuxt = (browser: string): ConfigOptions['nuxt'] => ({
  rootDir,
  // Built once beforehand (`pnpm build`), rather than once per worker.
  build: false,
  nuxtConfig: { nitro: { output: { dir: fileURLToPath(new URL('.output', import.meta.url)) } } },
  env: appEnv(browser),
  // `E2E_SERVER_LOGS=1`: the application's logs in the output.
  captureServerLogs: !process.env.E2E_SERVER_LOGS,
});

const BROWSERS = [
  { name: 'chromium', device: devices['Desktop Chrome'] },
  { name: 'webkit', device: devices['Desktop Safari'] },
];

export default defineConfig<ConfigOptions>({
  testDir: './test/e2e',
  globalSetup: './test/e2e/support/global-setup.ts',
  // The files of a browser follow one another on the same database.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // The files follow one story: once a test fails, the next ones fail too, each after its whole timeout. On CI the
  // run stops at the first failure instead of spending minutes on that cascade.
  maxFailures: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    locale: 'en-GB',
    timezoneId: 'Europe/Paris',
    geolocation: POSITION,
    permissions: ['geolocation'],
    trace: 'retain-on-failure',
  },
  projects: BROWSERS.flatMap(({ name, device }) => [
    {
      name: `setup-${name}`,
      testMatch: /setup\.setup\.ts$/,
      metadata: { browser: name },
      use: { ...device, nuxt: nuxt(name) },
    },
    {
      name,
      testMatch: /\.spec\.ts$/,
      dependencies: [`setup-${name}`],
      metadata: { browser: name },
      use: { ...device, nuxt: nuxt(name), storageState: storageStatePath(name) },
    },
  ]),
});
