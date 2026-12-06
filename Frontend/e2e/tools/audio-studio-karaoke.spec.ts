/**
 * The Karaoke mode in a real browser: tap-to-sync (by line) to a downloadable .lrc, opening an .lrc file, the colour wipe on
 * the screen (read back from the canvas pixels), the clock following the speed change, the MP4 export (opened again with
 * Mediabunny: size, duration, sound, and a frame with the lyrics in it), and the clear message when the browser cannot make video.
 * The wrapping / countdown / chord maths is in audio-studio-karaoke-unit.spec.ts, the .lrc and alignment logic in
 * audio-studio-lyrics-unit.spec.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { mockTools } from './fixtures';
import { makeWav, setRange, sine } from './audio-studio-helpers';

const song = { name: 'Song.wav', mimeType: 'audio/wav', buffer: makeWav(6, sine(220, 0.3), 44100) };
const LRC = '[00:01.00]<00:01.00>Hello <00:02.00>world\n[00:03.00]\n[00:04.00]<00:04.00>Second <00:05.00>line\n[00:06.00]\n';
const lrcFile = { name: 'song.lrc', mimeType: 'text/plain', buffer: Buffer.from(LRC) };
/** The colour of the sung part of a word (DEFAULT_THEME.sung = #fde047). */
const SUNG: [number, number, number] = [253, 224, 71];

async function openKaraoke(page: Page) {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByRole('radio', { name: 'Karaoke' }).click();
  await page.getByTestId('karaoke-backing-file').setInputFiles(song);
  await expect(page.getByTestId('karaoke')).toBeVisible({ timeout: 30_000 });
}

/** Opens the .lrc, and takes the chord display off the screen (it is drawn in the same yellow as the sung words). */
async function openWithLyrics(page: Page) {
  await openKaraoke(page);
  await page.getByTestId('karaoke-lrc-file').setInputFiles(lrcFile);
  await expect(page.getByTestId('karaoke-status')).toContainText('2 lines');
  await page.getByTestId('karaoke-chords').uncheck();
}

async function nextFrames(page: Page, n = 3) {
  await page.evaluate((count) => new Promise<void>((resolve) => {
    let left = count;
    const step = () => { left -= 1; if (left <= 0) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), n);
}

/** How many pixels of the live screen are (about) the sung colour. */
async function sungPixels(page: Page): Promise<number> {
  await nextFrames(page);
  return page.getByTestId('karaoke-canvas').evaluate((el, colour) => {
    const canvas = el as HTMLCanvasElement;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - colour[0]) < 40 && Math.abs(data[i + 1] - colour[1]) < 40 && Math.abs(data[i + 2] - colour[2]) < 40) count += 1;
    }
    return count;
  }, SUNG);
}

async function seekTo(page: Page, seconds: number) {
  await setRange(page.getByTestId('karaoke-seek'), seconds);
}

function lrcRows(text: string): Array<{ time: number; text: string }> {
  return [...text.matchAll(/^\[(\d+):(\d{2})\.(\d{2})\](.+)$/gmu)].map((m) => ({ time: Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 100, text: m[4].trim() }));
}

test.describe('Karaoke', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });

  test('asks for a song first, then shows the screen', async ({ page }) => {
    await page.goto('/en/dashboard/tools/audio-studio');
    await page.getByRole('radio', { name: 'Karaoke' }).click();
    await expect(page.getByTestId('karaoke-choose-backing')).toBeVisible();
    await expect(page.getByTestId('karaoke')).toHaveCount(0);
    await page.getByTestId('karaoke-backing-file').setInputFiles(song);
    await expect(page.getByTestId('karaoke-canvas')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('karaoke-time')).toContainText('/ 0:06');
  });

  test('tapping along times the lines, the .lrc download has them, and the shift buttons move them all', async ({ page }) => {
    test.setTimeout(90_000);
    await openKaraoke(page);
    await page.getByTestId('karaoke-tap-line').click();
    await expect(page.getByTestId('karaoke-error')).toContainText('Paste the lyrics first');

    await page.getByTestId('karaoke-text').fill('First line here\nSecond line here\nThird line here');
    await page.getByTestId('karaoke-tap-line').click();
    await expect(page.getByTestId('karaoke-tapping')).toBeVisible();
    await expect(page.getByTestId('karaoke-tap-next')).toHaveText('First line here');
    await page.waitForTimeout(600);
    await page.keyboard.press('Space');
    await expect(page.getByTestId('karaoke-tap-progress')).toHaveText('1 of 3');
    await expect(page.getByTestId('karaoke-tap-next')).toHaveText('Second line here');
    await page.waitForTimeout(900);
    await page.getByTestId('karaoke-tap').click();
    await expect(page.getByTestId('karaoke-tap-progress')).toHaveText('2 of 3');
    // A tap made by mistake is taken back.
    await page.getByTestId('karaoke-tap-undo').click();
    await expect(page.getByTestId('karaoke-tap-progress')).toHaveText('1 of 3');
    await page.waitForTimeout(700);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('karaoke-tap-progress')).toHaveText('2 of 3');
    await page.waitForTimeout(900);
    await page.keyboard.press('Space');

    // The third tap was the last one: the sync ends by itself and the song stops.
    await expect(page.getByTestId('karaoke-tapping')).toHaveCount(0);
    await expect(page.getByTestId('karaoke-status')).toContainText('3 lines');
    await expect(page.getByTestId('karaoke-play')).toHaveAttribute('aria-label', 'Play');

    const download = async () => {
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('karaoke-export-lrc').click()]);
      expect(file.suggestedFilename()).toMatch(/\.lrc$/u);
      return lrcRows(fs.readFileSync((await file.path())!, 'utf8'));
    };
    const rows = await download();
    expect(rows.map((r) => r.text)).toEqual(['First line here', 'Second line here', 'Third line here']);
    expect(rows[0].time).toBeGreaterThan(0.1);
    expect(rows[0].time).toBeLessThan(1.5);
    for (let i = 1; i < rows.length; i += 1) {
      const gap = rows[i].time - rows[i - 1].time;
      expect(gap).toBeGreaterThan(0.5);
      expect(gap).toBeLessThan(2);
    }

    await page.getByTestId('karaoke-nudge-p05').click();
    await expect(page.getByTestId('karaoke-offset')).toContainText('+0.5');
    const shifted = await download();
    shifted.forEach((row, i) => expect(row.time).toBeCloseTo(rows[i].time + 0.5, 1));
  });

  test('an .lrc file fills the lyrics box, and the screen wipes each word as it is sung', async ({ page }) => {
    await openWithLyrics(page);
    await expect(page.getByTestId('karaoke-text')).toHaveValue('Hello world\nSecond line');
    await expect(page.getByTestId('karaoke-status')).toContainText('4 words');

    // Before the first word: the line is only "coming up", nothing is wiped.
    await seekTo(page, 0.3);
    expect(await sungPixels(page)).toBeLessThan(30);
    // Halfway through "Hello": part of it is wiped.
    await seekTo(page, 1.5);
    const half = await sungPixels(page);
    expect(half).toBeGreaterThan(300);
    // "Hello" done and "world" nearly done: clearly more than before.
    await seekTo(page, 2.9);
    expect(await sungPixels(page)).toBeGreaterThan(half * 1.6);
    // The second line takes over; its first word is just starting.
    await seekTo(page, 4.1);
    const second = await sungPixels(page);
    expect(second).toBeLessThan(half);
  });

  test('a file that is not lyrics, or too large, gets a message and changes nothing', async ({ page }) => {
    await openWithLyrics(page);
    await page.getByTestId('karaoke-lrc-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('just some words without any times') });
    await expect(page.getByTestId('karaoke-error')).toContainText('No timed lines');
    await expect(page.getByTestId('karaoke-status')).toContainText('2 lines');
    await page.getByTestId('karaoke-lrc-file').setInputFiles({ name: 'huge.lrc', mimeType: 'text/plain', buffer: Buffer.alloc(1024 * 1024 + 10, 'a') });
    await expect(page.getByTestId('karaoke-error')).toContainText('too large');
    await expect(page.getByTestId('karaoke-status')).toContainText('2 lines');
  });

  test('editing the text after timing warns that the timing is old', async ({ page }) => {
    await openWithLyrics(page);
    await expect(page.getByTestId('karaoke-text-changed')).toHaveCount(0);
    await page.getByTestId('karaoke-text').fill('Hello brave new world\nSecond line');
    await expect(page.getByTestId('karaoke-text-changed')).toBeVisible();
    await page.getByTestId('karaoke-clear').click();
    await expect(page.getByTestId('karaoke-text')).toHaveValue('');
    await expect(page.getByTestId('karaoke-export-lrc')).toBeDisabled();
  });

  test('lyrics are timed on the original song, so slowing the song down keeps the words with the sound', async ({ page }) => {
    test.setTimeout(120_000);
    await openWithLyrics(page);
    await setRange(page.getByTestId('karaoke-speed'), 0.5);
    await expect(page.getByTestId('karaoke-pitch-status')).toContainText('Rendering', { timeout: 10_000 });
    await expect(page.getByTestId('karaoke-pitch-status')).not.toContainText('Rendering', { timeout: 60_000 });
    await expect(page.getByTestId('karaoke-time')).toContainText('/ 0:12');
    // 1.5 s into the slowed song is 0.75 s of the original: "Hello" (1.0 s) has not started.
    await seekTo(page, 1.5);
    expect(await sungPixels(page)).toBeLessThan(30);
    // 3.0 s into the slowed song is 1.5 s of the original: halfway through "Hello".
    await seekTo(page, 3);
    expect(await sungPixels(page)).toBeGreaterThan(300);
  });

  test('moves to the next mode without leaving the song playing', async ({ page }) => {
    await openWithLyrics(page);
    await page.getByTestId('karaoke-play').click();
    await expect(page.getByTestId('karaoke-play')).toHaveAttribute('aria-label', 'Pause');
    await page.getByRole('radio', { name: 'Vocal booth' }).click();
    await page.getByRole('radio', { name: 'Karaoke' }).click();
    await expect(page.getByTestId('karaoke-play')).toHaveAttribute('aria-label', 'Play');
    // The lyrics are still there.
    await expect(page.getByTestId('karaoke-status')).toContainText('2 lines');
  });
});

test.describe('Karaoke video', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });

  test('makes a 16:9 MP4 with the sound and the lyrics, and a 9:16 one for phones', async ({ page }) => {
    test.setTimeout(240_000);
    await openWithLyrics(page);
    const makeVideo = async (testId: string) => {
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), page.getByTestId(testId).click()]);
      expect(file.suggestedFilename()).toMatch(/\.mp4$/u);
      const bytes = fs.readFileSync((await file.path())!);
      expect(bytes.subarray(4, 8).toString('ascii')).toBe('ftyp');
      await expect(page.getByTestId('karaoke-video-done')).toContainText('.mp4');
      return bytes;
    };

    // Mediabunny's own build is loaded into the page to read the file back (size, duration, tracks, one decoded frame).
    const mediabunny = fs.readFileSync(path.join(process.cwd(), 'node_modules/mediabunny/dist/bundles/mediabunny.min.mjs'), 'utf8');
    const inspect = async (bytes: Buffer, atSeconds: number) => page.evaluate(async ({ source, base64, at, colour }) => {
      const load = new Function('url', 'return import(url)') as (url: string) => Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any -- Mediabunny's types are not available inside the page
      const mb = await load(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
      const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const input = new mb.Input({ source: new mb.BlobSource(new Blob([raw], { type: 'video/mp4' })), formats: mb.ALL_FORMATS });
      const video = await input.getPrimaryVideoTrack();
      const audio = await input.getPrimaryAudioTrack();
      const sink = new mb.CanvasSink(video, { width: video.displayWidth, height: video.displayHeight, fit: 'fill' });
      const frame = await sink.getCanvas(at);
      const canvas = frame.canvas as HTMLCanvasElement | OffscreenCanvas;
      const { data } = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height);
      let sung = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - colour[0]) < 60 && Math.abs(data[i + 1] - colour[1]) < 60 && Math.abs(data[i + 2] - colour[2]) < 60) sung += 1;
      }
      return {
        duration: await input.computeDuration(), width: video.displayWidth as number, height: video.displayHeight as number,
        videoCodec: video.codec as string, audioCodec: audio ? (audio.codec as string) : null, sung,
      };
    }, { source: mediabunny, base64: bytes.toString('base64'), at: atSeconds, colour: SUNG });

    const landscape = await inspect(await makeVideo('karaoke-video-landscape'), 2.9);
    expect(landscape).toMatchObject({ width: 1280, height: 720 });
    expect(landscape.duration).toBeGreaterThan(5.8);
    expect(landscape.duration).toBeLessThan(6.5);
    expect(landscape.audioCodec).not.toBeNull();
    // Almost all of "Hello world" is wiped at 2.9 s: the frame in the file has the lyrics in it, not an empty screen.
    expect(landscape.sung).toBeGreaterThan(500);

    const portrait = await inspect(await makeVideo('karaoke-video-portrait'), 2.9);
    expect(portrait).toMatchObject({ width: 720, height: 1280 });
    expect(portrait.sung).toBeGreaterThan(300);
    // The studio is usable again afterwards.
    await expect(page.getByTestId('karaoke-video-landscape')).toBeEnabled();
    await expect(page.getByTestId('karaoke-play')).toBeEnabled();
  });

  test('needs timed lyrics first', async ({ page }) => {
    await openKaraoke(page);
    await expect(page.getByTestId('karaoke-video-landscape')).toBeDisabled();
    await expect(page.getByTestId('karaoke-video-portrait')).toBeDisabled();
  });
});

test.describe('Karaoke video in a browser without video encoding', () => {
  test.beforeEach(async ({ page }) => {
    await mockTools(page);
    await page.addInitScript(() => { delete (window as unknown as Record<string, unknown>).VideoEncoder; });
  });

  test('explains that this browser cannot make MP4 and leaves everything else working', async ({ page }) => {
    await openWithLyrics(page);
    await page.getByTestId('karaoke-video-landscape').click();
    await expect(page.getByTestId('karaoke-video-error')).toContainText('cannot make MP4 video');
    await expect(page.getByTestId('karaoke-video-progress')).toHaveCount(0);
    await expect(page.getByTestId('karaoke-video-landscape')).toBeEnabled();
    await page.getByTestId('karaoke-play').click();
    await expect(page.getByTestId('karaoke-play')).toHaveAttribute('aria-label', 'Pause');
  });
});
