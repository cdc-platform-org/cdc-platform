// "What is CDC / why learn with us" block + presentation video: compact on the
// home page, full on /about. The API is mocked (nothing here needs a backend);
// the video test adapts to the committed config (placeholder now, the real
// click-to-play flow as soon as a recording is configured in
// src/config/presentationVideo.ts), so it keeps protecting the "no video bytes
// before play" rule after the recording is uploaded.
import { test, expect, type Page } from '@playwright/test';
import courses from './fixtures/learning-courses.json';
import about from '../src/data/aboutHubSeed.json';
import ka from '../public/locales/ka/cdcIntro.json';
import en from '../public/locales/en/cdcIntro.json';
import de from '../public/locales/de/cdcIntro.json';
import { PRESENTATION_VIDEO, isSafeMediaUrl, playablePresentation } from '../src/config/presentationVideo';

const COPY = { ka, en, de } as const;
const PREFIX = { ka: '', en: '/en', de: '/de' } as const;
type Lang = keyof typeof COPY;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() })));
  await page.route('**/api/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    const data = pathname.endsWith('/courses') ? courses : pathname.endsWith('/site-content/about') ? { page: 'about', content: about } : pathname.includes('/site-content/') ? null : [];
    return route.fulfill({ json: { data } });
  });
});

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.describe('presentation config (pure logic)', () => {
  test('only same-site paths and https URLs are playable', () => {
    for (const ok of ['/videos/a.mp4', '/images/p.jpg', 'https://cdn.example.com/a.webm']) expect(isSafeMediaUrl(ok), ok).toBe(true);
    for (const bad of ['', '/', '//evil.example/a.mp4', 'http://insecure.example/a.mp4', 'javascript:alert(1)', 'data:video/mp4;base64,AAAA', '/videos\\a.mp4', '/a b.mp4', 'file:///c:/a.mp4']) expect(isSafeMediaUrl(bad), bad).toBe(false);
  });

  test('nothing configured means no player; unsafe entries are dropped', () => {
    expect(playablePresentation({ sources: [], poster: null, captions: [] })).toBeNull();
    expect(playablePresentation({ sources: [{ src: 'javascript:alert(1)', type: 'video/mp4' }], poster: null, captions: [] })).toBeNull();
    const media = playablePresentation({
      sources: [{ src: '/videos/x.webm', type: 'video/webm' }, { src: '//evil.example/x.mp4', type: 'video/mp4' }],
      poster: 'http://insecure.example/p.jpg',
      captions: [{ lang: 'ka', label: 'ქართული', src: '/videos/x.ka.vtt' }, { lang: 'en', label: 'English', src: 'javascript:1' }],
    });
    expect(media?.sources.map(s => s.src)).toEqual(['/videos/x.webm']);
    expect(media?.poster).toBeNull();
    expect(media?.captions.map(c => c.lang)).toEqual(['ka']);
  });
});

for (const lang of Object.keys(COPY) as Lang[]) {
  const copy = COPY[lang];

  test(`${lang} home: compact block with the right copy, four advantages and a link to the full block`, async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${PREFIX[lang] || '/'}`);
    const block = page.locator('[data-cdc-intro="compact"]');
    await expect(block.getByRole('heading', { level: 2, name: copy.whatTitle })).toBeVisible();
    await expect(block.getByRole('heading', { level: 2, name: copy.whyTitle })).toBeVisible();
    await expect(block.getByText(copy.whatTextShort, { exact: true })).toBeVisible();
    await expect(block.getByRole('list', { name: copy.itemsLabel }).getByRole('listitem')).toHaveCount(7);
    await expect(block.locator('[data-advantage]')).toHaveCount(4);
    await expect(block.locator('[data-advantage="aia"]')).toContainText(copy.advantages.aia.title);
    await expect(block.getByRole('link', { name: copy.learnMore })).toHaveAttribute('href', /\/about#what-is-cdc$/);
    expect(await block.innerText()).not.toMatch(/\b(items|advantages|video)\.[a-zA-Z]/); // no raw i18n keys
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  test(`${lang} /about: full block with every area, the four advantages and calls to action`, async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${PREFIX[lang]}/about`);
    const block = page.locator('[data-cdc-intro="full"]');
    await expect(block.getByRole('heading', { level: 2, name: copy.whatTitle })).toBeVisible();
    await expect(block.getByText(copy.whatText, { exact: true })).toBeVisible();
    await expect(block.getByRole('list', { name: copy.itemsLabel }).getByRole('listitem')).toHaveCount(7);
    await expect(block.getByRole('list', { name: copy.itemsLabel }).getByText(copy.items.gigs.text, { exact: true })).toBeVisible();
    await expect(block.locator('[data-advantage]')).toHaveCount(4);
    await expect(block.locator('[data-advantage="aiTeacher"]')).toContainText(copy.advantages.aiTeacher.text);
    await expect(block.getByRole('link', { name: copy.ctaCourses })).toHaveAttribute('href', /\/courses$/);
    await expect(block.getByRole('link', { name: copy.ctaTools })).toHaveAttribute('href', /\/tools$/);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('the home link lands on the full block of the About page', async ({ page }) => {
  await page.goto('/en');
  await page.locator('[data-cdc-intro="compact"]').getByRole('link', { name: en.learnMore }).click();
  await expect(page).toHaveURL(/\/en\/about#what-is-cdc$/);
  await expect(page.locator('[data-cdc-intro="full"]')).toBeInViewport();
});

for (const [name, size] of [['mobile', { width: 375, height: 812 }], ['desktop', { width: 1280, height: 800 }]] as const) {
  test.describe(`${name} layout`, () => {
    test.use({ viewport: size });
    for (const path of ['/', '/about']) {
      test(`${path}: no horizontal scroll and the video frame fits the screen`, async ({ page }) => {
        await page.goto(path);
        const frame = page.getByTestId('presentation-video');
        await expect(frame).toBeVisible();
        const box = await frame.boundingBox();
        expect(box!.width).toBeLessThanOrEqual(size.width);
        expect(Math.abs(box!.width / box!.height - 16 / 9)).toBeLessThan(0.05);
        expect(await noHorizontalScroll(page)).toBe(true);
      });
    }
  });
}

test('presentation video: placeholder until configured, then no video bytes before play', async ({ page }) => {
  const configured = playablePresentation(PRESENTATION_VIDEO);
  const fileRequests: string[] = [];
  if (configured) {
    const path = new URL(configured.sources[0].src, 'http://localhost').pathname;
    page.on('request', request => { if (new URL(request.url()).pathname === path) fileRequests.push(request.url()); });
    await page.route(`**${path}`, route => route.fulfill({ status: 200, contentType: configured.sources[0].type, body: '' }));
  }
  await page.goto('/en');
  const frame = page.locator('[data-cdc-intro="compact"]').getByTestId('presentation-video');
  await frame.scrollIntoViewIfNeeded();
  if (!configured) {
    await expect(frame).toHaveAttribute('data-state', 'placeholder');
    await expect(frame.getByText(en.video.placeholderTitle)).toBeVisible();
    await expect(frame.locator('video, button')).toHaveCount(0);
    return;
  }
  await expect(frame).toHaveAttribute('data-state', 'ready');
  await expect(frame.locator('video')).toHaveCount(0); // lazy: no <video> element yet
  await page.waitForLoadState('networkidle');
  expect(fileRequests).toEqual([]); // and no download of the recording
  await frame.getByRole('button', { name: en.video.play }).click();
  await expect(frame.locator('video')).toHaveCount(1);
  await expect(frame).toHaveAttribute('data-state', /playing|error/);
  expect(fileRequests.length).toBeGreaterThan(0);
});
