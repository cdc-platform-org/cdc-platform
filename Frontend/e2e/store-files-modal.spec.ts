import { test, expect, Page } from '@playwright/test';

// The "your files" modal on /store/[id] with a long list. The product API is
// mocked in the browser (the id doesn't exist server-side, so SSR renders
// nothing and the client fetch is what fills the page) — no seeded data needed.
const PRODUCT_ID = '00000000-0000-4000-8000-0000000f11e5';
const FILE_COUNT = 40;

const product = {
  id: PRODUCT_ID,
  title: 'ბევრფაილიანი პროდუქტი',
  titleEn: 'Many files product',
  description: 'test',
  descriptionEn: 'test',
  price: 10,
  currentPrice: 10,
  saleActive: false,
  purchased: true,
  category: 'Templates',
  imageUrl: null,
  previewImages: [],
  howItWorksSteps: [],
  licenseType: 'PERSONAL_USE',
};

async function openModal(page: Page) {
  await page.route(`**/api/products/${PRODUCT_ID}`, (route) => route.fulfill({ json: { data: product } }));
  await page.route(`**/api/products/${PRODUCT_ID}/download`, (route) =>
    route.fulfill({
      json: {
        data: {
          fileUrl: 'https://example.invalid/1',
          licenseType: 'PERSONAL_USE',
          files: Array.from({ length: FILE_COUNT }, (_, i) => ({
            url: `https://example.invalid/${i + 1}`,
            name: `design-file-with-a-rather-long-name-${i + 1}.svg`,
          })),
        },
      },
    })
  );
  await page.goto(`/store/${PRODUCT_ID}`);
  await page.getByRole('button', { name: /^(download|ჩამოტვირთვა)/i }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Focus on X means the dialog's key handler is attached; fonts.ready, that a late
  // webfont won't re-wrap the license notice between two measurements.
  await expect(dialog.getByRole('button', { name: /^(close|დახურვა)$/i })).toBeFocused();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return dialog;
}

const viewports = [
  { name: 'desktop', width: 1280, height: 720, touch: false },
  { name: 'mobile', width: 375, height: 667, touch: true },
  { name: 'landscape phone', width: 667, height: 375, touch: true },
];

for (const vp of viewports) {
  test.describe(`Store files modal — ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });

    test('fits the screen, keeps header and notice, scrolls only the list', async ({ page }) => {
      const dialog = await openModal(page);
      const box = (await dialog.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(16);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height - 16);

      const close = dialog.getByRole('button', { name: /^(close|დახურვა)$/i });
      const notice = dialog.getByTestId('license-notice');
      const list = dialog.getByRole('list');
      const closeBefore = (await close.boundingBox())!;
      const noticeBefore = (await notice.boundingBox())!;

      const listBox = (await list.boundingBox())!;
      // Opening may have scrolled the page to reach the button; it must stay there.
      const pageScroll = await page.evaluate(() => window.scrollY);
      await page.mouse.move(listBox.x + listBox.width / 2, listBox.y + listBox.height / 2);
      await page.mouse.wheel(0, 5000);
      await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await page.mouse.wheel(0, 5000); // past the end: must not move the page behind
      await expect(dialog.getByRole('link').nth(FILE_COUNT - 1)).toBeInViewport();
      expect(await page.evaluate(() => window.scrollY)).toBe(pageScroll);

      expect(await close.boundingBox()).toEqual(closeBefore);
      expect(await notice.boundingBox()).toEqual(noticeBefore);
      await page.screenshot({ path: test.info().outputPath(`${vp.name}.png`) });
    });

    test('closes with Escape, backdrop and X, and unlocks the page', async ({ page }) => {
      const dialog = await openModal(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      const download = page.getByRole('button', { name: /^(download|ჩამოტვირთვა)/i }).first();
      await download.click();
      await dialog.click({ position: { x: 5, y: 5 } }); // inside the card: stays open
      await expect(dialog).toBeVisible();
      await page.mouse.click(5, 5);
      await expect(dialog).toHaveCount(0);

      await download.click();
      await dialog.getByRole('button', { name: /^(close|დახურვა)$/i }).click();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.style.overflow + document.body.style.overflow)).toBe('');
    });
  });
}
