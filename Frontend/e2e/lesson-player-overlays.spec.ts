import { test, expect, Page, Locator } from '@playwright/test';
import courses from './fixtures/learning-courses.json';

// Captions, the CC button and the callout cards of the AI video lesson on the learn page, with the API and the media mocked. It checks what
// only a browser can: the text follows the video, nothing covers anything else, and a language switch keeps the second and the player.
// The pure rules are in src/components/videoTutorials/__tests__/{overlayCues,languageSwitchFlow}.test.ts.
test.use({ storageState: { cookies: [], origins: [] } });

const COURSE = courses[0];
const USER = { id: 'a1b2c3d4-0000-0000-0000-000000000001', email: 'learner@cdc.test', name: 'Test Learner', role: 'Student', status: 'APPROVED', isVerifiedGraduate: false, isHrSpecialist: false, emailVerifiedAt: '2026-01-01T00:00:00Z', adminRole: null, createdAt: '2026-01-01T00:00:00Z', termsAcceptedAt: '2026-01-01T00:00:00Z' };
const SECONDS: Record<string, number> = { ka: 60, en: 60, de: 60 };
const url = (code: string) => `https://media.test/${code}.wav`;
const question = (timestampSec: number) => ({ timestampSec, question: `Question at ${timestampSec}?`, options: ['Yes', 'No'], correctIndex: 0, praiseText: 'Good', explanationText: 'Because' });

const OVERLAYS = {
  [url('en')]: {
    captions: [
      { start: 0, end: 9.7, text: 'Welcome. Today we look at why people leave a shop without buying.' },
      { start: 10, end: 19.7, text: 'The conversion rate tells us how many visits end in a sale, and it is the first number that a small online shop should watch.' },
      { start: 20, end: 29.7, text: 'Hidden delivery costs are the most common reason.' },
    ],
    callouts: [
      { start: 10, end: 18, kind: 'term', title: 'Conversion rate', text: 'The share of visits that end in a purchase. '.repeat(6).trim(), source: 'Online shop handbook' },
      { start: 20, end: 28, kind: 'source', title: 'Online shop handbook', text: 'Hidden delivery costs cause friction.', source: 'Online shop handbook' },
    ],
  },
  [url('ka')]: {
    captions: [{ start: 0, end: 11.7, text: 'მოგესალმებით.' }, { start: 12, end: 24, text: 'კონვერსიის მაჩვენებელი გვეუბნება, რამდენი ვიზიტი სრულდება შეძენით.' }],
    callouts: [{ start: 12, end: 20, kind: 'term', title: 'კონვერსიის მაჩვენებელი', text: 'შეძენით დასრულებული ვიზიტების წილი.' }],
  },
};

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

async function open(page: Page, overlays: 'ok' | 'fail' = 'ok', checkpoints: Record<string, number[]> = {}) {
  await page.addInitScript((user) => {
    localStorage.setItem('cdc_access_token', 'test-token');
    localStorage.setItem('cdc_user', JSON.stringify(user));
    localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() }));
  }, USER);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const video = (code: string, hasCaptions: boolean) => ({ mp4Url: url(code), seconds: SECONDS[code], checkpoints: (checkpoints[code] ?? []).map(question), ...(hasCaptions ? { hasCaptions } : {}) });
  const lesson = {
    locked: false, id: 'lesson-1', title: 'გაყიდვები', titleEn: 'Selling online', durationSeconds: 60, order: 0, resources: [], assignmentPrompt: null, assignmentPromptEn: null, completed: false,
    conspectusStatus: null, conspectusKa: null, conspectusEn: null, conspectusRu: null, embedUrl: null, thumbnailUrl: null, videos: {},
    // German is an older video: its captions are part of the picture.
    interactiveVideos: { en: video('en', true), ka: video('ka', true), de: video('de', false) },
  };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/video-overlays')) return overlays === 'ok' ? route.fulfill({ headers: cors, json: { data: { overlays: OVERLAYS } } }) : route.fulfill({ status: 500, headers: cors, json: { message: 'boom' } });
    if (path.endsWith('/auth/me')) return route.fulfill({ headers: cors, json: { data: USER, user: USER } });
    if (path.endsWith('/curriculum')) return route.fulfill({ headers: cors, json: { data: [{ id: 's1', title: 'Section', titleEn: 'Section', order: 0, lessons: [lesson] }], meta: { fullAccess: true } } });
    if (path.endsWith(`/courses/${COURSE.id}`)) return route.fulfill({ headers: cors, json: { data: COURSE } });
    if (path.endsWith('/progress')) return route.fulfill({ headers: cors, json: { data: { totalLessons: 1, completedLessons: 0, percent: 0 } } });
    if (path.endsWith('/exam/status')) return route.fulfill({ headers: cors, json: { data: { configured: false } } });
    return route.fulfill({ status: 404, headers: cors, json: { message: 'mock' } });
  });
  await page.route('https://media.test/*', (route) => {
    const body = silence(SECONDS[/([a-z]{2})[.]wav$/.exec(route.request().url())![1]]);
    const from = Number(/bytes=([0-9]+)-/.exec(route.request().headers().range ?? '')?.[1] ?? 0);
    return route.fulfill({ status: 206, headers: { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` }, body: body.subarray(from) });
  });
  await page.goto(`/en/courses/${COURSE.id}/learn`);
  await expect(page.locator('video')).toHaveJSProperty('readyState', 4);
}

const seek = (page: Page, seconds: number) => page.locator('video').evaluate((v: HTMLVideoElement, s) => new Promise<void>((done) => { v.dataset.mark = '1'; v.addEventListener('seeked', () => done(), { once: true }); v.currentTime = s; }), seconds);
const state = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => ({ file: v.src.split('/').pop(), time: v.currentTime, paused: v.paused, same: v.dataset.mark === '1' }));
const caption = (page: Page) => page.getByTestId('player-caption');
const card = (page: Page) => page.getByTestId('player-callout');
const cardText = (page: Page) => page.getByTestId('player-callout-text').filter({ visible: true });
const cc = (page: Page) => page.getByTestId('player-captions-toggle');
const apart = async (a: Locator, b: Locator) => {
  const [p, q] = [(await a.boundingBox())!, (await b.boundingBox())!];
  return p.x + p.width <= q.x + 1 || q.x + q.width <= p.x + 1 || p.y + p.height <= q.y + 1 || q.y + q.height <= p.y + 1;
};

test('captions follow the video; the CC button turns them off and the choice is remembered', async ({ page }) => {
  await open(page);
  await expect(caption(page)).toHaveText(/^Welcome/);
  await seek(page, 12);
  await expect(caption(page)).toHaveText(/^The conversion rate/);
  await seek(page, 40);
  await expect(caption(page)).toHaveCount(0); // nothing is said here
  await seek(page, 12);
  await cc(page).click();
  await expect(cc(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(caption(page)).toHaveCount(0);
  await expect(card(page)).toBeVisible(); // the cards are not captions
  await page.reload();
  await expect(cc(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(caption(page)).toHaveCount(0);
});

test('a callout card shows for its time only, opens and closes, and covers neither captions nor controls', async ({ page }) => {
  await open(page);
  await expect(cc(page)).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await seek(page, 11);
  await expect(card(page)).toContainText('Conversion rate');
  await expect(cardText(page)).toHaveCount(0);
  await card(page).getByRole('button', { expanded: false }).click();
  // Really readable, not just in the page: on a phone the text opens under the video, where there is room for it.
  await expect(cardText(page)).toContainText('The share of visits');
  await expect(cardText(page)).toContainText('Source: Online shop handbook');
  expect((await cardText(page).boundingBox())!.height).toBeGreaterThan(60);
  const root = page.locator('video').locator('..');
  for (const part of [card(page), cardText(page)]) for (const other of [caption(page), page.getByRole('slider', { name: 'Seek' }), cc(page), page.getByTestId('player-language-select')]) expect(await apart(part, other)).toBe(true);
  const [inner, outer] = [(await card(page).boundingBox())!, (await root.boundingBox())!];
  expect(inner.y).toBeGreaterThanOrEqual(outer.y);
  await seek(page, 19); // its time is over, but the learner is still reading
  await expect(cardText(page)).toContainText('The share of visits');
  await seek(page, 21); // the next one takes its place, closed
  await expect(card(page)).toContainText('Online shop handbook');
  await expect(cardText(page)).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Close card' }).click();
  await expect(card(page)).toHaveCount(0);
  await seek(page, 11);
  await seek(page, 29);
  await expect(card(page)).toHaveCount(0);
});

test('switching the language while playing: same player, same second, new text at once', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await seek(page, 13);
  await page.getByTestId('player-language-select').selectOption('ka');
  await expect(caption(page)).toHaveText(/^კონვერსიის/);
  await expect(card(page)).toContainText('კონვერსიის მაჩვენებელი');
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(13.2);
  expect(await state(page)).toMatchObject({ file: 'ka.wav', paused: false, same: true });
  expect((await state(page)).time).toBeLessThan(19);

  // An older video without stored captions: it plays on, and there is nothing to switch on or off.
  await page.getByTestId('player-language-select').selectOption('de');
  await expect(cc(page)).toHaveCount(0);
  await expect(caption(page)).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
  await expect.poll(async () => (await state(page)).file).toBe('de.wav');
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(13);
});

test('questions of the other language that lie before this second do not pull the video back', async ({ page }) => {
  await open(page, 'ok', { en: [30], ka: [6, 40] });
  await seek(page, 13);
  await page.getByTestId('player-language-select').selectOption('ka');
  await expect.poll(async () => (await state(page)).file).toBe('ka.wav');
  await expect.poll(async () => (await state(page)).time).toBeCloseTo(13, 0);
  await expect(page.getByText('Question at 6?')).toHaveCount(0);
  await seek(page, 41);
  await expect(page.getByText('Question at 40?')).toBeVisible();
});

test('captions that cannot be loaded never stop the video', async ({ page }) => {
  await open(page, 'fail');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(0.5);
  await expect(cc(page)).toHaveCount(0);
  await expect(page.getByText('This video is currently unavailable.')).toHaveCount(0);
});
