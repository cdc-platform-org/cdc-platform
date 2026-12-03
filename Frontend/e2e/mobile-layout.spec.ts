import { test, expect, type Page } from '@playwright/test';

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  // The outer guard must not conceal oversized headings or cards.
  const outside = await page.locator('h1, [data-course-card], [data-ai-tool], #instructor, #lessons details').evaluateAll(elements =>
    elements.filter(el => el.getClientRects().length).filter(el => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflowX === 'auto') return false;
      }
      const box = el.getBoundingClientRect();
      return box.left < -1 || box.right > innerWidth + 1;
    }).map(el => el.tagName + ':' + el.className));
  expect(outside).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  // Suppress unrelated consent overlays; the beta announcement stays visible.
  await page.addInitScript(() => localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: '2026-01-01' })));
});

for (const route of ['/', '/marketplace', '/store', '/store/mobile-product', '/courses', '/courses/mobile-course']) {
  test(`${route}: header, page width, footer and menu`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(route);
    const header = page.locator('nav').filter({ has: page.getByRole('link', { name: 'CDC', exact: true }) }).first();
    await expect(header).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await noOverflow(page);
    const logo = header.getByRole('link', { name: 'CDC', exact: true });
    const box = await logo.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    for (const control of await header.locator('button:visible, a[aria-label="CDC"]').all()) {
      const bounds = (await control.boundingBox())!;
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    await info.attach('initial-viewport', { body: await page.screenshot(), contentType: 'image/png' });
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(async () => Math.round((await header.boundingBox())!.y)).toBe(0);
    await noOverflow(page);
    if (page.viewportSize()!.width < 1280) {
      const menu = page.getByRole('button', { name: 'Toggle menu', exact: true });
      await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      await noOverflow(page);
      await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
    }
    await page.locator('footer').scrollIntoViewIfNeeded();
    await noOverflow(page);
    expect(errors).toEqual([]);
  });
}

test('product: contained thumbnails and immediately available purchase action', async ({ page }, info) => {
  await page.goto('/store/mobile-product');
  await expect(page.locator('h1')).toHaveText('ციფრული დიზაინის ნაკრები');
  const gallery = page.getByRole('button', { name: 'ციფრული დიზაინის ნაკრები', exact: true });
  const box = await gallery.boundingBox();
  if (page.viewportSize()!.width < 768) {
    expect(box!.x).toBe(16);
    expect(box!.x + box!.width).toBe(page.viewportSize()!.width - 16);
    await expect(page.getByRole('button', { name: /ყიდვა/ }).last()).toBeInViewport();
    await expect(page.locator('h1')).toBeInViewport();
  }
  const strip = page.getByRole('button', { name: 'ციფრული დიზაინის ნაკრები 1', exact: true }).locator('..');
  await strip.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  expect(await strip.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await noOverflow(page);
  await info.attach('product', { body: await page.screenshot(), contentType: 'image/png' });
  if (page.viewportSize()!.width < 768) {
    const sticky = page.locator('[data-mobile-buy-bar]');
    await expect(sticky).toBeVisible();
    await page.locator('[data-product-buy]').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await expect(sticky).toBeHidden();
  }
});

test('course: title, price, CTA, curriculum and instructor fit', async ({ page }, info) => {
  await page.goto('/courses/mobile-course');
  await expect(page.locator('h1')).toHaveText('ციფრული დიზაინის პრაქტიკული კურსი');
  if (page.viewportSize()!.width < 768) {
    await expect(page.locator('h1')).toBeInViewport();
    await expect(page.locator('aside').getByRole('button', { name: /ყიდვა/ })).toBeInViewport();
  }
  await page.getByRole('tab', { name: /სასწავლო პროგრამა|კურიკულუმი|პროგრამა/ }).click();
  await expect(page.locator('#lessons details').first()).toBeVisible();
  await noOverflow(page);
  await info.attach('curriculum', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByRole('tab').first().click();
  await page.locator('#instructor').scrollIntoViewIfNeeded();
  await noOverflow(page);
});

test('admin: full one-line label, compact panel link and notification popover', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('cdc_access_token', 'layout-fixture');
    localStorage.setItem('cdc_user', JSON.stringify({ id: 'layout-admin', name: 'მობილური აუდიტი', role: 'Student', adminRole: 'SUPER_ADMIN', termsAcceptedAt: '2026-01-01' }));
  });
  await page.goto('/marketplace');
  const label = page.locator('[data-admin-mode-bar]').getByText('ადმინისტრატორის რეჟიმი', { exact: true }).filter({ visible: true });
  await expect(label).toBeVisible();
  if (page.viewportSize()!.width < 768) {
    await expect(page.getByRole('link', { name: 'ადმინ პანელი', exact: true }).last()).toBeVisible();
    expect((await page.locator('[data-admin-mode-bar]').boundingBox())!.height).toBeLessThanOrEqual(45);
    expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.getByRole('button', { name: 'Notifications', exact: true }).click();
  const menu = page.getByRole('menu');
  const bounds = await menu.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await noOverflow(page);
  await info.attach('admin-notifications', { body: await page.screenshot(), contentType: 'image/png' });
});

test('catalog filters and search stay inside the viewport', async ({ page }) => {
  await page.goto('/marketplace');
  await page.getByRole('searchbox', { name: 'მოძებნე ხელსაწყო ან პროდუქტი...' }).fill('ციფრული');
  await expect(page.getByRole('link', { name: /ციფრული დიზაინის ნაკრები/ })).toBeVisible();
  await page.locator('[role="group"]').first().evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await noOverflow(page);
  const filters = page.locator('button').filter({ has: page.locator('svg.lucide-sliders-horizontal') }).first();
  if (await filters.isVisible()) {
    await filters.click();
    await expect(page.getByRole('dialog')).toBeInViewport();
    await noOverflow(page);
  }
  await page.goto('/courses');
  await page.getByRole('button').filter({ has: page.locator('svg.lucide-sliders-horizontal') }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await noOverflow(page);
});
