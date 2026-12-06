import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e', testMatch: 'mobile-layout.spec.ts', workers: 1,
  timeout: 45000,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/mobile-layout', open: 'never' }], ['json', { outputFile: 'test-results/mobile-layout.json' }]],
  use: { baseURL: 'http://127.0.0.1:3128', actionTimeout: 8000, contextOptions: { reducedMotion: 'reduce' }, screenshot: 'only-on-failure' },
  projects: [
    { name: 'android-360', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 800 } } },
    { name: 'inapp-390', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 },
      userAgent: `${devices['Pixel 7'].userAgent} [FB_IAB/FB4A;FBAV/500.0.0.0.0;] Instagram` } },
    { name: 'android-412', use: { ...devices['Pixel 7'], viewport: { width: 412, height: 915 } } },
    { name: 'desktop-1024', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 } } },
    { name: 'desktop-1280', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
  ],
  webServer: [
    { command: 'node e2e/fixtures/mobile-layout-api.mjs', url: 'http://127.0.0.1:4318/api/courses' },
    { command: 'node node_modules/next/dist/bin/next dev --webpack -p 3128', url: 'http://127.0.0.1:3128', timeout: 120000,
      env: { NEXT_PUBLIC_API_URL: 'http://127.0.0.1:4318/api', NEXT_TELEMETRY_DISABLED: '1' } },
  ],
});
