/** Tool UI regressions use mocked APIs; run against a local frontend with no backend/account setup. */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/tools', workers: 1, timeout: 90_000, reporter: 'list', outputDir: './test-results/tools',
  use: { ...devices['Desktop Chrome'], baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3125', trace: 'retain-on-failure' },
});
