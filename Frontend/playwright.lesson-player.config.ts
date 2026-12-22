import { defineConfig, devices } from '@playwright/test';

// Runs only e2e/lesson-player-overlays.spec.ts: captions, CC button and callout cards of the lesson player. The API and the media are
// mocked in the spec, so it needs no backend. Run: node node_modules/@playwright/test/cli.js test -c playwright.lesson-player.config.ts
export default defineConfig({
  testDir: './e2e',
  testMatch: 'lesson-player-overlays.spec.ts',
  workers: 1,
  timeout: 90000,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:3131', actionTimeout: 10000, screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: { command: 'node node_modules/next/dist/bin/next dev --webpack -p 3131', url: 'http://127.0.0.1:3131/robots.txt', timeout: 180000, env: { NEXT_TELEMETRY_DISABLED: '1' } },
});
