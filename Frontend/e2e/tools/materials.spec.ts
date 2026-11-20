/** Library user flows: edits, duplicate state isolation, worksheet print privacy and stale search responses. */
import { test, expect, type Page } from '@playwright/test';
import type { Material } from '../../src/services/educatorToolsService';

const user = { id: 'teacher', email: 'teacher@example.test', firstName: 'Teacher', lastName: 'Test', role: 'Student', status: 'APPROVED', adminRole: 'MANAGER', termsAcceptedAt: '2026-11-20T00:00:00Z' };
const material = (id: string, title = id): Material => ({ id, title, type: 'WORKSHEET', subject: null, grade: null, body: 'Student question\n\n---\n\nSecret answer',
  content: { output: { studentSheet: 'Student question', answerKey: 'Secret answer' } }, createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' });

async function setup(page: Page, rows: Material[]) {
  const materials = new Map(rows.map(row => [row.id, row]));
  await page.addInitScript(u => {
    localStorage.setItem('cdc_access_token', 'mock-token'); localStorage.setItem('cdc_user', JSON.stringify(u));
    localStorage.setItem('cdc_cookie_consent', 'accepted');
  }, user);
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (path === '/api/auth/me') return json({ user });
    if (path === '/api/educator-hub/state') return json({ data: { hasAccess: true, isVipActive: true, trialAvailable: false, trialActive: false, educatorVipTrialEndDate: null, usage: { generationsUsed: 0, generationsLimit: 100, gradingsUsed: 0, gradingsLimit: 100 } } });
    if (path === '/api/educator-hub/materials') {
      const query = new URL(route.request().url()).searchParams.get('q');
      if (query === 'slow') await new Promise(resolve => setTimeout(resolve, 900));
      const items = query ? [...materials.values()].filter(item => item.title.includes(query)) : [...materials.values()];
      return json({ data: { items, total: items.length, page: 1, pageSize: 30 } });
    }
    const match = path.match(/^\/api\/educator-hub\/materials\/([^/]+)(\/duplicate)?$/);
    if (match) {
      const row = materials.get(match[1]);
      if (!row) return json({ message: 'Missing' }, 404);
      if (match[2]) { const copy = { ...row, id: `${row.id}-copy`, title: `${row.title} (copy)` }; materials.set(copy.id, copy); return json({ data: copy }, 201); }
      if (route.request().method() === 'PATCH') { const updated = { ...row, ...route.request().postDataJSON() }; materials.set(row.id, updated); return json({ data: updated }); }
      return json({ data: row });
    }
    if (path.startsWith('/api/site-content/')) return json({ data: null });
    return json({ data: [], items: [], count: 0 });
  });
  await page.goto('/en/dashboard/tools/educator-hub?tab=materials');
  await expect(page.getByTestId('materials-tab')).toBeVisible();
  return materials;
}

test('reopened worksheet keeps its answer key separate, saves edits and can print students only', async ({ page }) => {
  const materials = await setup(page, [material('worksheet')]);
  await page.getByTestId('material-card').click();
  const detail = page.getByTestId('material-detail');
  const editors = detail.locator('textarea');
  await expect(editors).toHaveCount(2);
  await editors.first().fill('Edited student question');
  await detail.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(detail.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled();
  expect(materials.get('worksheet')?.content).toMatchObject({ output: { studentSheet: 'Edited student question', answerKey: 'Secret answer' } });
  await expect(page.getByTestId('worksheet-print-key')).toHaveClass('print-page-break');
  await detail.getByRole('checkbox').uncheck();
  await expect(page.getByTestId('worksheet-print')).toContainText('Edited student question');
  await expect(page.getByTestId('worksheet-print')).not.toContainText('Secret answer');
});

test('duplicate opens with a fresh editor state and delete confirmation reset', async ({ page }) => {
  await setup(page, [material('worksheet')]);
  await page.getByTestId('material-card').click();
  const detail = page.getByTestId('material-detail');
  await detail.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(detail.getByRole('button', { name: 'Yes, delete', exact: true })).toBeVisible();
  await detail.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(detail.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('worksheet (copy)');
  await expect(detail.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Yes, delete', exact: true })).toHaveCount(0);
});

test('invalid structured year-plan data falls back to a text editor', async ({ page }) => {
  await setup(page, [{ ...material('bad-plan'), type: 'YEAR_PLAN', content: { plan: { themes: [{}] } } }]);
  await page.getByTestId('material-card').click();
  await expect(page.getByTestId('material-detail').locator('textarea')).toHaveValue('Student question\n\n---\n\nSecret answer');
  await expect(page.getByTestId('year-plan-editor')).toHaveCount(0);
});

test('an older search response cannot overwrite a newer search', async ({ page }) => {
  await setup(page, [material('slow'), material('latest')]);
  const search = page.getByRole('textbox', { name: 'Search by title, subject or text' });
  await search.fill('slow');
  await page.waitForRequest(request => request.url().includes('q=slow'));
  const olderResponse = page.waitForResponse(response => response.url().includes('q=slow'));
  await search.fill('latest');
  await expect(page.getByTestId('material-card')).toHaveCount(1);
  await expect(page.getByTestId('material-card')).toHaveText(/latest/);
  await olderResponse;
  await expect(page.getByTestId('material-card')).toHaveText(/latest/);
});
