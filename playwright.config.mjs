import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://localhost:4173', ...devices['Pixel 7'] },
  webServer: { command: 'node tests/serve.mjs', url: 'http://localhost:4173/join.html', reuseExistingServer: true },
});
