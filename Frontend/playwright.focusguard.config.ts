import { defineConfig, devices } from '@playwright/test';

// Runs only e2e/course-focus-guard.spec.ts against a dev server you started yourself (no seeded backend needed:
// the spec mocks the API). Example: PLAYWRIGHT_BASE_URL=http://localhost:3117 npx playwright test -c playwright.focusguard.config.ts
export default defineConfig({
  testDir: './e2e',
  testMatch: 'course-focus-guard.spec.ts',
  workers: 1,
  timeout: 90000,
  reporter: 'list',
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3117', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } }],
});
