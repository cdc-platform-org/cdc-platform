import { test, expect, Page } from '@playwright/test';

// Language switcher inside the tutorial video player (/tutorials/<key>), with the public tutorial API and the media mocked at the network
// layer (no backend, no seeded user). It checks what only a browser can: the file is swapped in the SAME <video>, at the same second, and
// play/pause, mute and the choice survive. The pure rules are in src/components/videoTutorials/__tests__/tutorialLanguage.test.ts.

const KEY = 'custom:lang-test';
const SECONDS: Record<string, number> = { ka: 40, en: 60, tr: 20 };

/** Silent WAV of an exact length: a <video> plays it, so no binary fixture is needed. 8 kHz, 8 bit, mono. */
function silence(seconds: number): Buffer {
  const rate = 8000;
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + seconds * rate, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34);
  head.write('data', 36); head.writeUInt32LE(seconds * rate, 40);
  return Buffer.concat([head, Buffer.alloc(seconds * rate, 128)]);
}

/** Serves the item in `languages`; `failing` languages answer 500. */
async function mock(page: Page, languages: string[], failing: string[] = []) {
  // The cookie banner would cover the player's controls.
  await page.addInitScript(() => localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() })));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.includes('/public/video-tutorials/')) return route.fulfill({ status: 404, headers: cors, json: { message: 'mock' } });
    const wanted = url.searchParams.get('lang') ?? 'en';
    if (failing.includes(wanted)) return route.fulfill({ status: 500, headers: cors, json: { message: 'mock' } });
    const language = [wanted, 'en', 'ka'].find((l) => languages.includes(l)) ?? languages[0];
    return route.fulfill({ headers: cors, json: { data: { language, availableLanguages: languages, title: 'Test tutorial', mp4Url: `https://media.test/${language}.wav`, seconds: SECONDS[language], music: null } } });
  });
  await page.route('https://media.test/*', (route) => {
    const body = silence(SECONDS[/([a-z]{2})[.]wav$/.exec(route.request().url())![1]]);
    const from = Number(/bytes=([0-9]+)-/.exec(route.request().headers().range ?? '')?.[1] ?? 0);
    return route.fulfill({ status: 206, headers: { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` }, body: body.subarray(from) });
  });
}

const open = async (page: Page, locale: string) => {
  await page.goto(`/${locale}/tutorials/${encodeURIComponent(KEY)}`);
  await expect(page.locator('video')).toHaveJSProperty('readyState', 4);
};
const at = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => ({ file: v.src.split('/').pop(), time: v.currentTime, paused: v.paused, muted: v.muted, same: v.dataset.mark === '1' }));
const seek = (page: Page, seconds: number) => page.locator('video').evaluate((v: HTMLVideoElement, s) => new Promise<void>((done) => { v.dataset.mark = '1'; v.addEventListener('seeked', () => done(), { once: true }); v.currentTime = s; }), seconds);
const select = (page: Page) => page.getByTestId('player-language-select');

test('paused: the other language opens at the same second and stays paused, in the same player', async ({ page }) => {
  await mock(page, ['ka', 'en', 'tr']);
  await open(page, 'en');
  await expect(select(page).locator('option')).toHaveText(['ქართული', 'English', 'Türkçe']);
  await page.getByRole('button', { name: 'Mute', exact: true }).click();
  await seek(page, 12);
  await select(page).selectOption('ka');
  await expect.poll(async () => (await at(page)).file).toBe('ka.wav');
  await expect.poll(async () => (await at(page)).time).toBeCloseTo(12, 0);
  await page.waitForTimeout(600); // it would have started playing by now
  expect(await at(page)).toMatchObject({ paused: true, muted: true, same: true });
});

test('playing: it goes on playing from there, and a shorter video is clamped to its own length', async ({ page }) => {
  await mock(page, ['ka', 'en', 'tr']);
  await open(page, 'en');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await seek(page, 10);
  await select(page).selectOption('ka');
  await expect.poll(async () => (await at(page)).time).toBeGreaterThan(10.3);
  expect(await at(page)).toMatchObject({ file: 'ka.wav', paused: false, same: true });
  expect((await at(page)).time).toBeLessThan(16);

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await seek(page, 35);
  await select(page).selectOption('tr');
  await expect.poll(async () => (await at(page)).time).toBeCloseTo(19.5, 1);
});

test('after the end the switcher still works and the new language starts from the beginning', async ({ page }) => {
  await mock(page, ['ka', 'en', 'tr']);
  await open(page, 'tr');
  await seek(page, 19.6);
  await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
  const again = page.getByRole('button', { name: 'Tekrar izle' });
  await expect(again).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0); // a guide is no lesson: no Aia card, no "lesson complete"
  await select(page).selectOption('en');
  await expect(again).toBeHidden();
  await expect.poll(async () => (await at(page)).file).toBe('en.wav');
  expect(await at(page)).toMatchObject({ time: 0, paused: true });
});

test('the choice is remembered on the next visit, but not under another site language', async ({ page }) => {
  await mock(page, ['ka', 'en', 'tr']);
  await open(page, 'en');
  await select(page).selectOption('tr');
  await expect.poll(async () => (await at(page)).file).toBe('tr.wav');
  await open(page, 'en');
  await expect(select(page)).toHaveValue('tr');
  await open(page, 'ka');
  await expect(select(page)).toHaveValue('ka');
});

test('a language that fails to load leaves the current video in place', async ({ page }) => {
  await mock(page, ['ka', 'en'], ['ka']);
  await open(page, 'en');
  await seek(page, 5);
  const failed = page.waitForResponse((r) => r.url().includes('lang=ka'));
  await select(page).selectOption('ka');
  await failed;
  await expect(select(page)).toHaveValue('en');
  expect(await at(page)).toMatchObject({ file: 'en.wav', same: true });
});

test('a tutorial in one language has no switcher', async ({ page }) => {
  await mock(page, ['ka']);
  await open(page, 'en');
  await expect(select(page)).toHaveCount(0);
});
