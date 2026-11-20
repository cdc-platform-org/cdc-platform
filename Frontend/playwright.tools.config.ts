/** Isolated tool UI regressions with mocked APIs; no seeded account or running backend required. */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/tools',
  workers: 1,
  timeout: 45_000,
  reporter: 'list',
  outputDir: './test-results/tools',
  use: { ...devices['Desktop Chrome'], baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3124', trace: 'retain-on-failure' },
});
