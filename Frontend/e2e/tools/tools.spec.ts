/** Functional browser checks for remaining tools. Provider outputs are fixtures; local editors run for real. */
import { test, expect } from '@playwright/test';
import { access, mockTools } from './fixtures';

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed' && page.url() !== 'about:blank') await page.screenshot({ path: info.outputPath('screen.png'), fullPage: true });
});

test('Business AI shows distinct assistants and generates with the selected tool', async ({ page }) => {
  await mockTools(page);
  await page.goto('/en/dashboard/ai-tools');
  for (const name of ['B2B Content Generator', 'Market Analytics Agent', 'Business Assistant']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByText('Unlimited access active', { exact: true })).toBeVisible();
  await expect(page.getByText(/trial is active.*0 day/)).toHaveCount(0);
  await page.getByRole('textbox', { name: 'B2B Content Generator', exact: true }).fill('Write a short product announcement.');
  const request = page.waitForRequest(r => r.url().endsWith('/api/ai-agents/generate'));
  await page.getByRole('button', { name: 'Generate', exact: true }).first().click();
  expect((await request).postDataJSON()).toMatchObject({ tool: 'content', lang: 'en' });
  await expect(page.getByText('Generated business response.', { exact: true })).toBeVisible();
});

test('Business AI access errors offer retry without claiming a trial expired', async ({ page }) => {
  let failed = true;
  await mockTools(page, async (route, path) => {
    if (path !== '/api/ai-agents/state' || !failed) return false;
    await route.fulfill({ status: 503, json: { message: 'Temporary failure' } }); return true;
  });
  await page.goto('/en/dashboard/ai-tools');
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(page.getByText('Your trial has expired — contact CDC to continue.', { exact: true })).toHaveCount(0);
  failed = false; await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('Unlimited access active', { exact: true })).toBeVisible();
});

test('Code Studio runs JavaScript in an isolated frame and executes/reset SQL locally', async ({ page }) => {
  await mockTools(page); await page.goto('/en/dashboard/tools/code-studio');
  const preview = page.frameLocator('iframe[title="Frontend Live Preview"]');
  await preview.getByRole('button', { name: 'Run Action', exact: true }).click();
  await expect(preview.locator('#status')).toContainText('JavaScript event executed successfully');
  const frame = await page.locator('iframe[title="Frontend Live Preview"]').elementHandle();
  const content = await frame!.contentFrame();
  expect(await content!.evaluate(() => { try { return parent.localStorage.getItem('cdc_access_token'); } catch { return 'isolated'; } })).toBe('isolated');
  await page.getByRole('button', { name: 'SQL Database Lab', exact: true }).click();
  await page.locator('textarea').fill('SELECT name FROM students WHERE score >= 90;');
  await page.getByRole('button', { name: 'Run Query', exact: true }).click();
  await expect(page.locator('table tbody tr').first()).toBeVisible();
  await page.locator('textarea').fill('SELECT * FROM missing_table;');
  await page.getByRole('button', { name: 'Run Query', exact: true }).click();
  await expect(page.getByText(/unknown table|not found|does not exist/i)).toBeVisible();
  await page.getByRole('button', { name: 'Reset DB', exact: true }).click();
  await expect(page.locator('textarea')).toContainText('FROM students');
});

test('Design Studio preserves the site locale for its editor and AI mentor', async ({ page }) => {
  await mockTools(page); await page.goto('/fr/dashboard/tools/design-studio');
  await expect(page.locator('iframe[src*="/studio/photo/"]')).toHaveAttribute('src', /lang=fr/);
  await page.locator('button[aria-pressed]').filter({ has: page.locator('svg.lucide-sparkles') }).click();
  await page.locator('textarea').fill('Comment ajouter un calque ?');
  const request = page.waitForRequest(r => r.url().endsWith('/api/ai/design-mentor'));
  await page.locator('textarea').press('Enter');
  expect((await request).postDataJSON()).toMatchObject({ locale: 'fr', mode: 'photo' });
  await expect(page.getByText('Add a layer using the Layers panel.', { exact: true })).toBeVisible();
});

test('a generation hitting the trial cap opens the purchase screen', async ({ page }) => {
  let exhausted = false;
  await mockTools(page, async (route, path) => {
    if (path === '/api/ai-agents/generate') { exhausted = true; await route.fulfill({ status: 403, json: { code: 'TRIAL_LIMIT_REACHED', toolKey: 'ai-agents', paywall: true } }); return true; }
    if (path === '/api/digital-tools/ai-agents/access' && exhausted) { await route.fulfill({ json: { data: { ...access, allowed: false, source: 'NONE', lockedReason: 'TRIAL_LIMIT_REACHED', trial: { ...access.trial, state: 'EXHAUSTED', remaining: 0, used: 30 } } } }); return true; }
    return false;
  });
  await page.goto('/en/dashboard/ai-tools');
  await page.getByRole('textbox', { name: 'B2B Content Generator', exact: true }).fill('Generate a post');
  await page.getByRole('button', { name: 'Generate', exact: true }).first().click();
  await expect(page.getByRole('button', { name: /buy/i }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'B2B Content Generator', exact: true })).toHaveCount(0);
});

for (const path of ['media-studio', 'proctored-exam', 'chatbot-builder', 'coloring-pages']) {
  test(`${path} opens at 360px without document overflow`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 850 }); await mockTools(page);
    await page.goto(`/en/dashboard/tools/${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}

test('Georgian Business AI keeps distinct card labels readable at 360px', async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await context.addCookies([{ name: 'NEXT_LOCALE', value: 'ka', url: baseURL! }]);
  await mockTools(page); await page.goto('/dashboard/ai-tools');
  await expect(page.getByRole('heading', { name: 'B2B კონტენტ გენერატორი', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ბაზრის ანალიტიკის აგენტი', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
