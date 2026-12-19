/**
 * LEGO QR photo page and the paid CDC-button switch in a real browser, with mocked APIs (no backend or seeded account):
 *   /qr/<id>              pages/qr/[id].tsx: photos shown at once (no download), PDF as a secondary link, the CDC corner button only
 *                         when the server says showCdcButton, clear messages for 404 / traffic limit.
 *   /en/tools/qr-generator  a free account: the "Remove CDC corner button" switch carries a Premium mark and a 402 from the server
 *                         opens the plan dialog (reason 'branding'); a 10 MB logo is accepted, one byte more is refused.
 * Run: next build + next start -p 3124, then `npx playwright test -c playwright.tools.config.ts qr-viewer`.
 */
import { expect, test, type Page } from '@playwright/test';
import { mockTools } from './fixtures';

const ID = 'AbCdEfGhI1';
// 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function mockViewer(page: Page, status: number, body: unknown) {
  await page.route('https://cdn.test/**', (route) => route.fulfill({ body: PNG, contentType: 'image/png' }));
  await page.route(`**/api/qr-view/${ID}`, (route) => route.fulfill({ status, json: body }));
}

const view = (showCdcButton: boolean) => ({
  data: {
    title: 'Menu 2027',
    pages: [
      { url: 'https://cdn.test/qr-uploads/page-1.webp', width: 1200, height: 1600 },
      { url: 'https://cdn.test/qr-uploads/page-2.webp', width: 1600, height: 1200 },
    ],
    pdfUrl: `https://api.test/q/${ID}`,
    showCdcButton,
  },
});

test.describe('photo page /qr/<id>', () => {
  test('shows the photos in order, the PDF as a secondary link and the CDC corner button of a free QR; nothing downloads', async ({ page }) => {
    await mockViewer(page, 200, view(true));
    const downloads: string[] = [];
    page.on('download', (d) => downloads.push(d.suggestedFilename()));
    await page.goto(`/en/qr/${ID}`);
    await expect(page.getByTestId('qr-viewer-title')).toHaveText('Menu 2027');
    const pages = page.getByTestId('qr-viewer-page');
    await expect(pages).toHaveCount(2);
    await expect(pages.nth(0)).toHaveAttribute('src', 'https://cdn.test/qr-uploads/page-1.webp');
    await expect(pages.nth(1)).toHaveAttribute('src', 'https://cdn.test/qr-uploads/page-2.webp');
    await expect(pages.nth(0)).toHaveAttribute('width', '1200');
    await expect(page.getByTestId('qr-viewer-pdf')).toHaveAttribute('href', `https://api.test/q/${ID}`);
    const cta = page.getByTestId('qr-viewer-cdc-cta');
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', /\/tools\/qr-generator$/);
    expect(await cta.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // A bare page: no site header or footer around the photos.
    await expect(page.locator('header nav, footer')).toHaveCount(0);
    expect(downloads).toEqual([]);
  });

  test('a paid QR whose owner removed the button: no CDC corner button at all', async ({ page }) => {
    await mockViewer(page, 200, view(false));
    await page.goto(`/qr/${ID}`);
    await expect(page.getByTestId('qr-viewer-page')).toHaveCount(2);
    await expect(page.getByTestId('qr-viewer-cdc-cta')).toHaveCount(0);
  });

  test('unknown photos and a used-up traffic month get their own message', async ({ page }) => {
    await mockViewer(page, 404, { code: 'NOT_FOUND' });
    await page.goto(`/en/qr/${ID}`);
    await expect(page.getByTestId('qr-viewer-missing')).toContainText('not found');
    await page.unroute(`**/api/qr-view/${ID}`);
    await page.route(`**/api/qr-view/${ID}`, (route) => route.fulfill({ status: 429, json: { code: 'TRAFFIC_LIMIT' } }));
    await page.reload();
    await expect(page.getByTestId('qr-viewer-limit')).toContainText('traffic limit');
  });
});

const freeStatus = {
  isAdmin: false,
  freeCodes: { limit: 5, used: 0, remaining: 5 },
  plan: { active: false, planKey: null, expiresAt: null },
  daily: { limit: 50, used: 0, remaining: 50 },
  promo: { active: true, endsAt: '2027-03-31T20:00:00.000Z' },
  plans: [{ key: 'monthly', priceTetri: 2900, days: 30 }, { key: 'annual', priceTetri: 24900, days: 365 }],
  uploads: { tier: 'free', maxMb: { image: 10, document: 10 }, quotaBytes: 20 * 1024 * 1024, usedBytes: 0, pdfImages: { maxImages: 5, maxTotalMb: 40 } },
  traffic: { limitBytes: 2 * 1024 ** 3, usedBytes: 0 },
};

async function openGenerator(page: Page, branding: { status: number; body: unknown }) {
  await mockTools(page, async (route, path) => {
    if (path === '/api/payments/qr-code/status') { await route.fulfill({ json: freeStatus }); return true; }
    if (path === '/api/payments/qr-code/promo') { await route.fulfill({ json: { active: true, endsAt: '2027-03-31T20:00:00.000Z' } }); return true; }
    if (path === '/api/qr-uploads/image') {
      await route.fulfill({ status: 201, json: { data: { url: `https://api.test/q/${ID}`, viewerUrl: `http://localhost:3124/qr/${ID}`, publicId: ID, brandingRemoved: false } } });
      return true;
    }
    if (path === `/api/qr-uploads/${ID}/branding`) { await route.fulfill({ status: branding.status, json: branding.body }); return true; }
    return false;
  });
  await page.goto('/en/tools/qr-generator');
  await expect(page.getByTestId('qr-tab-image')).toBeVisible();
}

test.describe('generator: CDC button switch and logo limit (free account)', () => {
  test('the header is accurate: link & photo codes free, the promo badge from the server, Premium with prices', async ({ page }) => {
    await openGenerator(page, { status: 402, body: { code: 'PREMIUM_REQUIRED' } });
    await expect(page.getByTestId('qr-free-base-chip')).toContainText('Link & photo QR codes are free');
    await expect(page.getByTestId('qr-promo-badge')).toContainText('All QR codes free until March 31');
    await expect(page.getByTestId('qr-premium-chip')).toContainText('no CDC button');
  });

  test('a photo QR holds the photo page link; removing the CDC button is Premium and a 402 opens the plan dialog', async ({ page }) => {
    await openGenerator(page, { status: 402, body: { code: 'PREMIUM_REQUIRED' } });
    await page.getByTestId('qr-tab-image').click();
    await page.locator('#qr-file').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('qr-uploaded-url')).toContainText(`/qr/${ID}`);
    await expect(page.getByTestId('qr-branding-premium')).toBeVisible();
    await page.getByTestId('qr-branding-toggle').click();
    await expect(page.getByTestId('qr-paywall')).toHaveAttribute('data-reason', 'branding');
    await expect(page.getByTestId('qr-branding')).toHaveAttribute('data-removed', 'false');
  });

  test('when the server allows it (a plan bought meanwhile), the switch removes the button', async ({ page }) => {
    await openGenerator(page, { status: 200, body: { data: { publicId: ID, brandingRemoved: true } } });
    await page.getByTestId('qr-tab-image').click();
    await page.locator('#qr-file').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
    await page.getByTestId('qr-branding-toggle').click();
    await expect(page.getByTestId('qr-branding')).toHaveAttribute('data-removed', 'true');
    await expect(page.getByTestId('qr-paywall')).toHaveCount(0);
  });

  test('a 10 MB logo is accepted and drawn, one byte more is refused', async ({ page }) => {
    await openGenerator(page, { status: 402, body: {} });
    // A real PNG padded after its end marker to exactly 10 MB: browsers ignore the trailing bytes, so it still decodes.
    const tenMb = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024 - PNG.length)]);
    await page.getByTestId('qr-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: tenMb });
    await expect(page.getByRole('img', { name: 'Your logo' })).toBeVisible();
    await expect(page.getByText('The logo exceeds 10 MB.')).toHaveCount(0);
    await page.getByTestId('qr-logo-file').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.concat([tenMb, Buffer.alloc(1)]) });
    await expect(page.getByText('The logo exceeds 10 MB.')).toBeVisible();
  });
});
