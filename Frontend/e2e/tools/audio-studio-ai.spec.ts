/**
 * The two AI helpers of the Audio & Karaoke Studio in a real browser, against a MOCKED server (no worker, no Azure, no credits
 * are touched): AI stem separation (hidden / unavailable / the whole job from upload to the opened mixer / credits, busy and
 * failed-job messages / resuming a failed download without paying again) and "Auto-sync with AI" for the lyrics (hidden, timing
 * pasted lyrics, writing lyrics from the recording, the language sent, what the recording is, and the error messages).
 * The pure logic is in audio-studio-ai-unit.spec.ts; the real worker and speech services are NOT exercised by anything here.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { mockTools } from './fixtures';
import { makeWav, parseWav, setRange, sine } from './audio-studio-helpers';

const song = { name: 'My Song.wav', mimeType: 'audio/wav', buffer: makeWav(6, sine(220, 0.3), 44100) };
const STEM_NAMES = ['vocals', 'drums', 'bass', 'other', 'guitar', 'piano'];

interface Server {
  stems: { available: boolean; reason: 'NOT_CONFIGURED' | 'WORKER_DOWN' | null; busy: boolean };
  lyrics: { available: boolean };
  balance: { free: boolean; totalAvailable: number };
  /** Answer of POST /stems when it is not a success. */
  startError: { status: number; body: Record<string, unknown> } | null;
  /** Status answers in order; the last one repeats. */
  job: Array<Record<string, unknown>>;
  /** How many stem downloads (in all) fail before they start to work. */
  failDownloads: number;
  words: Array<{ text: string; start: number; end: number }>;
  lyricsError: { status: number; body: Record<string, unknown> } | null;
  // what the page did
  started: Buffer[];
  polls: number;
  downloads: Record<string, number>;
  deleted: number;
  transcribed: Buffer[];
}

function newServer(patch: Partial<Server> = {}): Server {
  return {
    stems: { available: true, reason: null, busy: false },
    lyrics: { available: true },
    balance: { free: false, totalAvailable: 40 },
    startError: null,
    job: [{ status: 'running', progress: 0.5, stems: [] }, { status: 'done', progress: 1, stems: STEM_NAMES }],
    failDownloads: 0,
    words: [
      { text: 'Hello', start: 1, end: 1.8 }, { text: 'world', start: 1.8, end: 3 },
      { text: 'Second', start: 4, end: 4.5 }, { text: 'line', start: 4.5, end: 6 },
    ],
    lyricsError: null,
    started: [], polls: 0, downloads: {}, deleted: 0, transcribed: [],
    ...patch,
  };
}

/** The studio API as the page would see it. */
async function mockStudio(page: Page, server: Server) {
  await mockTools(page, async (route: Route, path: string) => {
    if (!path.startsWith('/api/audio-studio/')) return false;
    const request = route.request();
    const rest = path.slice('/api/audio-studio/'.length);
    if (rest === 'capabilities') {
      await route.fulfill({ json: { data: {
        stems: { ...server.stems, credits: 12, maxMinutes: 8, maxUploadMb: 40 },
        lyrics: { available: server.lyrics.available, reason: server.lyrics.available ? null : 'NOT_CONFIGURED', credits: 8, maxMinutes: 10 },
        balance: server.balance,
      } } });
      return true;
    }
    if (rest === 'stems' && request.method() === 'POST') {
      server.started.push(request.postDataBuffer() ?? Buffer.alloc(0));
      if (server.startError) await route.fulfill({ status: server.startError.status, json: server.startError.body });
      else await route.fulfill({ status: 202, json: { data: { token: 'job-token', status: 'queued', credits: 12, expiresAt: new Date(Date.now() + 3600_000).toISOString() } } });
      return true;
    }
    if (rest === 'stems/job-token' && request.method() === 'GET') {
      const answer = server.job[Math.min(server.polls, server.job.length - 1)];
      server.polls += 1;
      await route.fulfill({ json: { data: answer } });
      return true;
    }
    const file = /^stems\/job-token\/files\/(\w+)$/u.exec(rest);
    if (file && request.method() === 'GET') {
      const name = file[1];
      server.downloads[name] = (server.downloads[name] ?? 0) + 1;
      if (server.failDownloads > 0) { server.failDownloads -= 1; await route.fulfill({ status: 502, json: { code: 'FAILED', message: 'x' } }); }
      else await route.fulfill({ status: 200, contentType: 'audio/flac', body: makeWav(2, sine(100 + STEM_NAMES.indexOf(name) * 80, 0.3), 44100) });
      return true;
    }
    if (rest === 'stems/job-token' && request.method() === 'DELETE') {
      server.deleted += 1;
      await route.fulfill({ status: 204 });
      return true;
    }
    if (rest === 'lyrics/transcribe' && request.method() === 'POST') {
      server.transcribed.push(request.postDataBuffer() ?? Buffer.alloc(0));
      if (server.lyricsError) await route.fulfill({ status: server.lyricsError.status, json: server.lyricsError.body });
      else await route.fulfill({ json: { data: { provider: 'whisper', seconds: 6, words: server.words, credits: 8 } } });
      return true;
    }
    return false;
  });
}

/** A multipart field's text value. */
function field(body: Buffer, name: string): string | null {
  const match = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`, 'u').exec(body.toString('latin1'));
  return match ? match[1] : null;
}

/** The bytes of the uploaded `audio` file part. */
function audioPart(body: Buffer): Buffer {
  const text = body.toString('latin1');
  const header = text.indexOf('name="audio"');
  const start = text.indexOf('\r\n\r\n', header) + 4;
  const boundary = text.slice(0, text.indexOf('\r\n')); // the first line of the body
  return body.subarray(start, text.indexOf(`\r\n${boundary}`, start));
}

async function openStemsMode(page: Page) {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByRole('radio', { name: 'Pro stem mixer' }).click();
}

async function chooseSong(page: Page) {
  await page.getByTestId('ai-stems-file').setInputFiles(song);
  await expect(page.getByTestId('ai-stems-name')).toHaveText('My Song.wav');
}

async function openKaraoke(page: Page) {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByRole('radio', { name: 'Karaoke' }).click();
  await page.getByTestId('karaoke-backing-file').setInputFiles(song);
  await expect(page.getByTestId('karaoke')).toBeVisible({ timeout: 30_000 });
}

test.describe('AI stem separation', () => {
  test('is hidden until the server has it switched on', async ({ page }) => {
    await mockStudio(page, newServer({ stems: { available: false, reason: 'NOT_CONFIGURED', busy: false } }));
    await openStemsMode(page);
    await expect(page.getByTestId('stem-loader')).toBeVisible();
    await expect(page.getByTestId('stem-choose')).toBeVisible(); // bringing your own stems is untouched
    await expect(page.getByTestId('ai-stems-panel')).toHaveCount(0);
  });

  test('is hidden when the server cannot be asked at all', async ({ page }) => {
    await mockTools(page, async (route, path) => {
      if (!path.startsWith('/api/audio-studio/')) return false;
      await route.fulfill({ status: 500, json: { message: 'down' } });
      return true;
    });
    await openStemsMode(page);
    await expect(page.getByTestId('stem-choose')).toBeVisible();
    await expect(page.getByTestId('ai-stems-panel')).toHaveCount(0);
  });

  test('says so when the worker is down, and your own stems still work', async ({ page }) => {
    await mockStudio(page, newServer({ stems: { available: false, reason: 'WORKER_DOWN', busy: false } }));
    await openStemsMode(page);
    await expect(page.getByTestId('ai-stems-unavailable')).toContainText('not available right now');
    await expect(page.getByTestId('ai-stems-unavailable')).toContainText('Nothing is charged');
    await expect(page.getByTestId('ai-stems-start')).toHaveCount(0);
    await page.getByTestId('stem-files').setInputFiles([{ name: 'Song (Drums).wav', mimeType: 'audio/wav', buffer: makeWav(2, sine(100, 0.3), 44100) }]);
    await page.getByTestId('stem-open').click();
    await expect(page.getByTestId('stem-mixer')).toBeVisible({ timeout: 30_000 });
  });

  test('needs the song and the consent, shows the price, and runs the whole job into the mixer', async ({ page }) => {
    test.setTimeout(90_000);
    const server = newServer();
    await mockStudio(page, server);
    await openStemsMode(page);
    await expect(page.getByTestId('ai-stems-cost')).toHaveText('Costs 12 AI credits · you have 40');
    await expect(page.getByTestId('ai-stems-start')).toBeDisabled();
    await chooseSong(page);
    await expect(page.getByTestId('ai-stems-start')).toBeDisabled(); // no consent yet
    await page.getByTestId('ai-stems-consent').check();
    await expect(page.getByTestId('ai-stems-start')).toBeEnabled();
    await page.getByTestId('ai-stems-start').click();

    await expect(page.getByTestId('ai-stems-status')).toBeVisible();
    await expect(page.getByTestId('ai-stems-start')).toBeDisabled();
    await expect(page.getByTestId('stem-mixer')).toBeVisible({ timeout: 60_000 });

    // The server got the song with the consent, and only once.
    expect(server.started).toHaveLength(1);
    expect(field(server.started[0], 'consent')).toBe('true');
    expect(audioPart(server.started[0]).equals(song.buffer)).toBe(true);
    // Each separator stem landed on its mixer row (vocals -> lead vocals, piano -> keys); the other rows stay absent.
    for (const key of ['leadVocals', 'drums', 'bass', 'guitar', 'keys', 'other']) await expect(page.getByTestId(`stem-row-${key}`)).toBeVisible();
    await expect(page.getByTestId('stem-row-backingVocals')).toHaveCount(0);
    for (const name of STEM_NAMES) expect(server.downloads[name]).toBe(1);
    // The project is named after the song, and the server was told it can free its copy.
    await expect.poll(() => server.deleted).toBe(1);
    await expect(page.getByTestId('ai-stems-panel')).toHaveCount(0); // the loader is gone
  });

  test('tells you when the credits are not enough, with the way to get more', async ({ page }) => {
    await mockStudio(page, newServer({ startError: { status: 429, body: { code: 'CREDITS_EXHAUSTED', needed: 12, available: 3, message: 'x' } } }));
    await openStemsMode(page);
    await chooseSong(page);
    await page.getByTestId('ai-stems-consent').check();
    await page.getByTestId('ai-stems-start').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('not have enough AI credits');
    await expect(page.getByTestId('ai-credits-link')).toHaveAttribute('href', '/en/dashboard/ai-credits');
    await expect(page.getByTestId('ai-stems-start')).toBeEnabled();
  });

  test('a busy service is explained and nothing is charged', async ({ page }) => {
    await mockStudio(page, newServer({ startError: { status: 503, body: { code: 'WORKER_BUSY', message: 'x' } } }));
    await openStemsMode(page);
    await chooseSong(page);
    await page.getByTestId('ai-stems-consent').check();
    await page.getByTestId('ai-stems-start').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('busy');
    await expect(page.getByTestId('ai-stems-error')).toContainText('Nothing was charged');
    await expect(page.getByTestId('ai-stems-resume')).toHaveCount(0);
  });

  test('a failed job says its credits were returned', async ({ page }) => {
    test.setTimeout(60_000);
    await mockStudio(page, newServer({ job: [{ status: 'failed', error: 'TOO_LONG', refunded: true }] }));
    await openStemsMode(page);
    await chooseSong(page);
    await page.getByTestId('ai-stems-consent').check();
    await page.getByTestId('ai-stems-start').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('too long', { timeout: 30_000 });
    await expect(page.getByTestId('ai-stems-refunded')).toHaveText('Your credits were returned.');
    await expect(page.getByTestId('ai-stems-resume')).toHaveCount(0);
  });

  test('a song longer than the limit is refused before anything is sent or paid', async ({ page }) => {
    test.setTimeout(60_000);
    const server = newServer();
    await mockStudio(page, server);
    await openStemsMode(page);
    // 9 minutes (the limit is 8) as a small 8 kHz WAV: the browser reads its length from the header.
    await page.getByTestId('ai-stems-file').setInputFiles({ name: 'Long Song.wav', mimeType: 'audio/wav', buffer: makeWav(540, sine(220, 0.3), 8000) });
    await page.getByTestId('ai-stems-consent').check();
    await page.getByTestId('ai-stems-start').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('too long', { timeout: 20_000 });
    expect(server.started).toHaveLength(0);
  });

  test('a job that is paid for cannot be paid for twice, and survives a reload of the page', async ({ page }) => {
    test.setTimeout(150_000);
    const server = newServer({ job: [{ status: 'done', progress: 1, stems: STEM_NAMES }], failDownloads: 3 });
    await mockStudio(page, server);
    await openStemsMode(page);
    await chooseSong(page);
    await page.getByTestId('ai-stems-consent').check();
    await page.getByTestId('ai-stems-start').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('could not be downloaded', { timeout: 60_000 });
    await expect(page.getByTestId('ai-stems-resume')).toBeVisible();
    await expect(page.getByTestId('ai-stems-start')).toBeDisabled(); // "Try again" is free; "Start" would charge a second time
    await chooseSong(page); // picking the song again is no way round that
    await expect(page.getByTestId('ai-stems-resume')).toBeVisible();
    await expect(page.getByTestId('ai-stems-start')).toBeDisabled();

    await page.reload();
    await page.getByRole('radio', { name: 'Pro stem mixer' }).click();
    await expect(page.getByTestId('ai-stems-resume')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('ai-stems-resume').click();
    await expect(page.getByTestId('stem-mixer')).toBeVisible({ timeout: 60_000 });
    expect(server.started).toHaveLength(1); // still the one payment
    expect(server.deleted).toBe(1);
  });

  test('a job the server no longer knows after a reload says so and lets you start again', async ({ page }) => {
    test.setTimeout(60_000);
    const server = newServer();
    await mockStudio(page, server);
    await page.route('**/api/audio-studio/stems/old-token', (route) => route.fulfill({ status: 404, json: { code: 'JOB_NOT_FOUND', message: 'x' } }));
    await page.addInitScript(() => { if (!window.sessionStorage.getItem('seeded')) { window.sessionStorage.setItem('seeded', '1'); window.sessionStorage.setItem('cdc-audio-studio-ai-stems-job', JSON.stringify({ token: 'old-token', songName: 'Old' })); } });
    await openStemsMode(page);
    await page.getByTestId('ai-stems-resume').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('no longer available', { timeout: 30_000 });
    await expect(page.getByTestId('ai-stems-resume')).toHaveCount(0); // nothing left to pick up: the saved job is forgotten
    expect(await page.evaluate(() => window.sessionStorage.getItem('cdc-audio-studio-ai-stems-job'))).toBeNull();
  });

  test('a stem that cannot be downloaded is retried, then resumed for free', async ({ page }) => {
    test.setTimeout(120_000);
    const server = newServer({ job: [{ status: 'done', progress: 1, stems: STEM_NAMES }], failDownloads: 3 });
    await mockStudio(page, server);
    await openStemsMode(page);
    await chooseSong(page);
    await page.getByTestId('ai-stems-consent').check();
    await page.getByTestId('ai-stems-start').click();
    await expect(page.getByTestId('ai-stems-error')).toContainText('could not be downloaded', { timeout: 60_000 });
    expect(server.downloads.vocals).toBe(3); // three tries, then it stops and says so
    await page.getByTestId('ai-stems-resume').click();
    await expect(page.getByTestId('stem-mixer')).toBeVisible({ timeout: 60_000 });
    expect(server.started).toHaveLength(1); // the song was sent, and paid for, only once
    expect(server.polls).toBe(1);
  });
});

test.describe('Auto-sync with AI', () => {
  test('is hidden until the server has it switched on', async ({ page }) => {
    await mockStudio(page, newServer({ lyrics: { available: false } }));
    await openKaraoke(page);
    await expect(page.getByTestId('karaoke-tap-line')).toBeVisible();
    await expect(page.getByTestId('ai-sync-panel')).toHaveCount(0);
  });

  test('times the pasted lyrics from a 16 kHz mono recording of the song', async ({ page }) => {
    const server = newServer();
    await mockStudio(page, server);
    await openKaraoke(page);
    await expect(page.getByTestId('ai-sync-cost')).toHaveText('Costs 8 AI credits · you have 40');
    await expect(page.getByTestId('ai-sync-language')).toHaveValue('en'); // the screen is English
    await page.getByTestId('karaoke-text').fill('Hello world\nSecond line');
    await expect(page.getByTestId('ai-sync-start')).toBeDisabled(); // no consent yet
    await page.getByTestId('ai-sync-consent').check();
    await page.getByTestId('ai-sync-start').click();

    await expect(page.getByTestId('ai-sync-result')).toContainText('4 of 4 words');
    await expect(page.getByTestId('karaoke-status')).toContainText('2 lines');
    await expect(page.getByTestId('karaoke-text')).toHaveValue('Hello world\nSecond line');
    await expect(page.getByTestId('karaoke-nudge-p01')).toBeEnabled();

    expect(server.transcribed).toHaveLength(1);
    const body = server.transcribed[0];
    expect(field(body, 'consent')).toBe('true');
    expect(field(body, 'locale')).toBe('en-US');
    const wav = parseWav(audioPart(body));
    expect(wav.sampleRate).toBe(16000);
    expect(wav.channels).toBe(1);
    expect(wav.bits).toBe(16);
    expect(wav.frames / wav.sampleRate).toBeCloseTo(6, 1);
    let loud = 0;
    for (const sample of wav.data[0]) loud = Math.max(loud, Math.abs(sample));
    expect(loud).toBeGreaterThan(0.2); // the song itself is in it, not silence
  });

  test('what was paid for is reused after the pasted text is fixed: no second recording is sent', async ({ page }) => {
    const server = newServer();
    await mockStudio(page, server);
    await openKaraoke(page);
    await page.getByTestId('karaoke-text').fill('completely unrelated words that were never sung here at all');
    await page.getByTestId('ai-sync-consent').check();
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-error')).toContainText('do not match your lyrics');
    await page.getByTestId('karaoke-text').fill('Hello world\nSecond line');
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-result')).toContainText('4 of 4 words');
    expect(server.transcribed).toHaveLength(1);
  });

  test('at a slower speed the recording sent is still the song as it was (its own timeline)', async ({ page }) => {
    test.setTimeout(120_000);
    const server = newServer();
    await mockStudio(page, server);
    await openKaraoke(page);
    await setRange(page.getByTestId('karaoke-speed'), 0.5);
    await expect(page.getByTestId('karaoke-pitch-status')).toContainText('Rendering', { timeout: 10_000 });
    await expect(page.getByTestId('karaoke-pitch-status')).not.toContainText('Rendering', { timeout: 60_000 });
    await expect(page.getByTestId('karaoke-time')).toContainText('/ 0:12'); // the song now lasts twice as long...
    await page.getByTestId('karaoke-text').fill('Hello world\nSecond line');
    await page.getByTestId('ai-sync-consent').check();
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-result')).toContainText('4 of 4 words');
    const wav = parseWav(audioPart(server.transcribed[0]));
    expect(wav.frames / wav.sampleRate).toBeCloseTo(6, 1); // ...but what is sent is the original 6 seconds
  });

  test('writes the lyrics from the recording when none were pasted, in the chosen language', async ({ page }) => {
    const server = newServer();
    await mockStudio(page, server);
    await openKaraoke(page);
    await expect(page.getByText('The lyrics box is empty')).toBeVisible();
    await page.getByTestId('ai-sync-language').selectOption('ka');
    await page.getByTestId('ai-sync-consent').check();
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-result')).toContainText('wrote 4 words');
    await expect(page.getByTestId('karaoke-text')).toHaveValue(/Hello world/u);
    await expect(page.getByTestId('karaoke-status')).toContainText('words');
    expect(field(server.transcribed[0], 'locale')).toBe('ka-GE');
  });

  test('no recognised speech and unmatched lyrics are explained and leave the lyrics alone', async ({ page }) => {
    const server = newServer({ lyricsError: { status: 422, body: { code: 'NO_SPEECH', message: 'x' } } });
    await mockStudio(page, server);
    await openKaraoke(page);
    await page.getByTestId('karaoke-text').fill('Hello world');
    await page.getByTestId('ai-sync-consent').check();
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-error')).toContainText('No singing or speech');
    await expect(page.getByTestId('karaoke-status')).toHaveCount(0);

    server.lyricsError = null;
    await page.getByTestId('karaoke-text').fill('completely unrelated words that were never sung here at all');
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-error')).toContainText('do not match your lyrics');
    await expect(page.getByTestId('karaoke-status')).toHaveCount(0);
    await expect(page.getByTestId('karaoke-text')).toHaveValue('completely unrelated words that were never sung here at all');
  });

  test('not enough credits links to the credits page', async ({ page }) => {
    await mockStudio(page, newServer({ lyricsError: { status: 429, body: { code: 'CREDITS_EXHAUSTED', needed: 8, available: 0, message: 'x' } } }));
    await openKaraoke(page);
    await page.getByTestId('ai-sync-consent').check();
    await page.getByTestId('ai-sync-start').click();
    await expect(page.getByTestId('ai-sync-error')).toContainText('not have enough AI credits');
    await expect(page.getByTestId('ai-sync-credits-link')).toHaveAttribute('href', '/en/dashboard/ai-credits');
  });

  test('the team is told it is free', async ({ page }) => {
    await mockStudio(page, newServer({ balance: { free: true, totalAvailable: 0 } }));
    await openKaraoke(page);
    await expect(page.getByTestId('ai-sync-cost')).toHaveText('Free for the CDC team');
  });
});

const LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;

test.describe('AI panels in every language', () => {
  for (const locale of LOCALES) {
    test(`${locale}: the stems and auto-sync panels show translated text, not keys`, async ({ page }) => {
      await mockStudio(page, newServer());
      await page.goto(`/${locale}/dashboard/tools/audio-studio`);
      await page.getByTestId('studio-mode-stems').click();
      const stems = page.getByTestId('ai-stems-panel');
      await expect(stems).toBeVisible();
      const stemsText = await stems.innerText();
      expect(stemsText).not.toMatch(/ai\.(lyrics|stems|consent|cost)/u);
      if (locale !== 'en') expect(stemsText).not.toContain('Separate with AI');
      await page.getByTestId('studio-mode-karaoke').click();
      await page.getByTestId('karaoke-backing-file').setInputFiles(song);
      await expect(page.getByTestId('karaoke')).toBeVisible({ timeout: 30_000 });
      const sync = page.getByTestId('ai-sync-panel');
      await expect(sync).toBeVisible();
      for (const text of [await sync.innerText(), await page.getByTestId('ai-sync-cost').innerText()]) {
        expect(text).not.toMatch(/ai\.(lyrics|stems|consent|cost)/u);
        expect(text.trim().length).toBeGreaterThan(20);
      }
      // The numbers of the price line made it through the translation.
      await expect(page.getByTestId('ai-sync-cost')).toContainText('8');
      await expect(page.getByTestId('ai-sync-cost')).toContainText('40');
      if (locale !== 'en') await expect(sync).not.toContainText('Auto-sync with AI');
    });
  }
});
