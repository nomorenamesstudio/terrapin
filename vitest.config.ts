import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // e2e/*.spec.ts belong to Playwright (`npm run e2e`), not to Vitest
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
});
