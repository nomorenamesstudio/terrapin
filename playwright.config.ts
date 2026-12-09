import { defineConfig } from '@playwright/test';

// The default port stays 4174; PW_PORT lets a busy machine run the suite elsewhere
// without squatting on a port another dev server already owns.
const port = Number(process.env.PW_PORT ?? 4174);

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 }, // software WebGL on a busy machine loads slowly
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `npm run build:test && npx vite preview --outDir dist-test --port ${port} --strictPort`,
    port,
    reuseExistingServer: false, // never test against a stale or production build
  },
});
