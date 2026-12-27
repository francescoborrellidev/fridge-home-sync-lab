import { defineConfig } from '@playwright/test';

// The production build: the service worker only exists there. Own port, so `npm run dev` can stay up.
const BASE = 'http://localhost:5191';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  expect: { timeout: 10_000 },
  use: { baseURL: BASE, trace: 'retain-on-failure' },
  webServer: {
    command: 'npx vite preview',
    url: BASE,
    reuseExistingServer: false,
  },
});
