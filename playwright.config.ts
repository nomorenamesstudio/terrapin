import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 }, // software WebGL on a busy machine loads slowly
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://localhost:4174' },
  webServer: {
    command: 'npm run build:test && npx vite preview --outDir dist-test --port 4174 --strictPort',
    port: 4174,
    reuseExistingServer: false, // never test against a stale or production build
  },
});
