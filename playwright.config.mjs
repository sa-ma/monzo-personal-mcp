import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './browser-tests',
  workers: 1,
  retries: 0,
  timeout: 20_000,
  use: { browserName: 'chromium', ignoreHTTPSErrors: true },
});
