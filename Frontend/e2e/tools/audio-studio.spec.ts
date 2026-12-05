/**
 * Audio Studio, in a real browser: open a file, edit (trim / cut / undo / redo), change pitch and speed independently,
 * remove vocals, normalise, export WAV / MP3 and check the exported audio's frequency, length and loudness. Also: the
 * file is never uploaded, signed-out visitors are redirected, and no COOP/COEP headers are sent (they would break the
 * site's Google sign-in popup and embedded players). Synthesised fixtures only; APIs are mocked (fixtures.ts).
 */
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockTools } from './fixtures';
import { dominantFrequency, makeWav, openStudio, parseWav, peakOf, setRange, sine, toneLevel } from './audio-studio-helpers';

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();

/** 5 s stereo track: second k carries a different pure tone (200, 300, 400, 500, 600 Hz). */
const staircase = { name: 'steps.wav', mimeType: 'audio/wav', buffer: makeWav(5, (t) => sine(200 + 100 * Math.floor(t), 0.5)(t)) };
const a440 = { name: 'a440.wav', mimeType: 'audio/wav', buffer: makeWav(4, sine(440, 0.5)) };

async function exportWav(page: Page): Promise<ReturnType<typeof parseWav>> {
  await tab(page, 'Export');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-start').click()]);
  return parseWav(fs.readFileSync((await download.path())!));
}

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/en/dashboard/tools/audio-studio');
  await expect(page).toHaveURL(/\/auth\/login/, { timeout: 20_000 });
});

test.describe('signed in', () => {
test.beforeEach(async ({ page }) => { await mockTools(page); });

test('opens a file, draws the waveform, never uploads it and sends no COOP/COEP headers', async ({ page }) => {
  const uploads: number[] = [];
  page.on('request', (request) => { const body = request.postDataBuffer(); if (body && body.length > 4096) uploads.push(body.length); });
  const response = await page.goto('/en/dashboard/tools/audio-studio');
  expect(response!.headers()['cross-origin-opener-policy']).toBeUndefined();
  expect(response!.headers()['cross-origin-embedder-policy']).toBeUndefined();
  await page.getByTestId('file-input').setInputFiles(a440);
  await expect(page.getByTestId('studio')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('file-name')).toHaveText('a440.wav');
  await expect(page.getByTestId('time')).toContainText('0:04.0');
  // wavesurfer draws inside a shadow root: wait until it has put a canvas there.
  await expect.poll(() => page.getByTestId('waveform').evaluate((host) => !!host.firstElementChild?.shadowRoot?.querySelector('canvas'))).toBe(true);
  expect(uploads).toEqual([]);
});

test('links to the open-source notices page that credits LAME (LGPL) and the other libraries', async ({ page }) => {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByTestId('licenses-link').click();
  await expect(page).toHaveURL(/\/open-source-notices$/);
  await expect(page.getByRole('heading', { name: 'Open-source software' })).toBeVisible();
  const body = page.locator('body');
  for (const text of ['LAME MP3 Encoder', 'LGPL-2.0-or-later', 'Mediabunny', 'wavesurfer.js', 'Signalsmith Stretch', 'web-audio-beat-detector']) await expect(body).toContainText(text);
  await expect(page.getByRole('link', { name: 'Original source code' })).toHaveAttribute('href', /sourceforge\.net\/projects\/lame/);
});

test('plays, pauses and responds to the keyboard', async ({ page }) => {
  await openStudio(page, a440);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
  await expect.poll(async () => (await page.getByTestId('time').innerText()).startsWith('0:00.') && !(await page.getByTestId('time').innerText()).startsWith('0:00.0')).toBe(true);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Play');
  await page.keyboard.press('Home');
  await expect(page.getByTestId('time')).toContainText('0:00.0 / 0:04.0');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByTestId('time')).toContainText('0:01.0 / 0:04.0');
  // A mouse-clicked tab keeps focus, but Space must still play (and a slider keeps its arrow keys).
  await tab(page, 'Pitch & speed');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
  await page.keyboard.press('Space');
  await page.getByTestId('pitch').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('pitch-value')).toHaveText('+0.5');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
});

test('Ctrl+Z works right after dragging a slider, also on the Georgian keyboard layout', async ({ page }) => {
  await openStudio(page, a440);
  await tab(page, 'Pitch & speed');
  await setRange(page.getByTestId('pitch'), 3);
  await expect(page.getByTestId('pitch-value')).toHaveText('+3');
  await page.keyboard.press('Control+Z'); // the slider still has focus
  await expect(page.getByTestId('pitch-value')).toHaveText('0');
  await page.keyboard.press('Control+Y');
  await expect(page.getByTestId('pitch-value')).toHaveText('+3');
  // Georgian layout: the physical Z key reports key 'ზ' but code 'KeyZ'.
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ზ', code: 'KeyZ', ctrlKey: true, bubbles: true })));
  await expect(page.getByTestId('pitch-value')).toHaveText('0');
});

test('starting an export stops playback and the transport goes back to Play', async ({ page }) => {
  await openStudio(page, a440);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
  await tab(page, 'Export');
  await Promise.all([page.waitForEvent('download'), page.getByTestId('export-start').click()]);
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Play');
});

test('trim, cut, undo and redo edit the timeline without touching the source', async ({ page }) => {
  await openStudio(page, staircase);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight'); // 2 s
  await page.getByTestId('mark-start').click();
  await page.keyboard.press('Shift+ArrowRight'); // 3 s
  await page.getByTestId('mark-end').click();
  await expect(page.getByTestId('selection-readout')).toContainText('0:01.0');

  await page.getByTestId('trim').click();
  await expect(page.getByTestId('time')).toContainText('/ 0:01.0');
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('time')).toContainText('/ 0:05.0');
  await page.getByTestId('redo').click();
  await expect(page.getByTestId('time')).toContainText('/ 0:01.0');
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('time')).toContainText('/ 0:05.0');

  // Cut seconds 2-3 (the 400 Hz second) and export: 4 s remain, 400 Hz is gone, the rest is in order.
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.getByTestId('mark-start').click();
  await page.keyboard.press('Shift+ArrowRight');
  await page.getByTestId('mark-end').click();
  await page.getByTestId('cut').click();
  await expect(page.getByTestId('time')).toContainText('/ 0:04.0');
  const wav = await exportWav(page);
  expect(wav.frames / wav.sampleRate).toBeCloseTo(4, 1);
  const hz = (from: number) => dominantFrequency(wav.data[0], wav.sampleRate, from + 0.2, from + 0.8);
  expect(hz(0)).toBeCloseTo(200, -1);
  expect(hz(1)).toBeCloseTo(300, -1);
  expect(hz(2)).toBeCloseTo(500, -1);
  expect(hz(3)).toBeCloseTo(600, -1);
});

test('pitch changes the key without changing the length; speed changes the length without changing the key', async ({ page }) => {
  await openStudio(page, a440);
  await tab(page, 'Pitch & speed');
  await setRange(page.getByTestId('pitch'), 6);
  await expect(page.getByTestId('pitch-value')).toHaveText('+6');
  let wav = await exportWav(page);
  expect(wav.frames / wav.sampleRate).toBeCloseTo(4, 1);
  expect(dominantFrequency(wav.data[0], wav.sampleRate, 1, 3)).toBeGreaterThan(440 * 1.38);
  expect(dominantFrequency(wav.data[0], wav.sampleRate, 1, 3)).toBeLessThan(440 * 1.45);

  await tab(page, 'Pitch & speed');
  await page.getByTestId('tone-reset').click();
  await setRange(page.getByTestId('speed'), 2);
  await expect(page.getByTestId('speed-value')).toHaveText('2x');
  wav = await exportWav(page);
  expect(wav.frames / wav.sampleRate).toBeCloseTo(2, 1);
  expect(dominantFrequency(wav.data[0], wav.sampleRate, 0.5, 1.5)).toBeGreaterThan(425);
  expect(dominantFrequency(wav.data[0], wav.sampleRate, 0.5, 1.5)).toBeLessThan(455);
});

test('lowering the key keeps the bass level and the drum-like clicks clean', async ({ page }) => {
  // A 60 Hz bass plus a short 1 kHz burst every half second (a stand-in for kick/snare transients).
  const burst = (t: number) => (t % 0.5 < 0.003 ? 0.8 * Math.sin(2 * Math.PI * 1000 * t) : 0);
  const track = makeWav(4, (t) => 0.4 * Math.sin(2 * Math.PI * 60 * t) + burst(t));
  await openStudio(page, { name: 'bass-and-clicks.wav', mimeType: 'audio/wav', buffer: track });
  await tab(page, 'Pitch & speed');
  await setRange(page.getByTestId('pitch'), -6);
  const wav = await exportWav(page);
  const channel = wav.data[0];
  const sr = wav.sampleRate;
  // 60 Hz down 6 semitones is 42.4 Hz; it must keep at least ~-2 dB of its 0.4 amplitude (a thinned bass would drop far below).
  expect(toneLevel(channel, sr, 60 * Math.pow(2, -0.5), 1, 3)).toBeGreaterThan(0.4 * 0.79);
  // A first difference removes the bass, leaving the transients: every burst stands out, and little smears between bursts.
  const edge = (from: number, to: number) => {
    let peak = 0;
    for (let i = Math.max(1, Math.floor(from * sr)); i < Math.min(channel.length, Math.floor(to * sr)); i += 1) peak = Math.max(peak, Math.abs(channel[i] - channel[i - 1]));
    return peak;
  };
  const original = 0.8 * 2 * Math.PI * 1000 / 44100; // the burst's steepest slope before processing
  for (const k of [2, 3, 4, 5, 6]) {
    expect(edge(k * 0.5 - 0.02, k * 0.5 + 0.1)).toBeGreaterThan(original * 0.45);
    expect(edge(k * 0.5 + 0.2, k * 0.5 + 0.4)).toBeLessThan(original * 0.25);
  }
});

test('the classic vocal remover cancels the centre and keeps the sides', async ({ page }) => {
  // 440 Hz in the centre (the "voice"), 880 Hz only left, 660 Hz only right.
  const song = makeWav(3, (t, c) => sine(440, 0.3)(t) + (c === 0 ? sine(880, 0.2)(t) : sine(660, 0.2)(t)));
  await openStudio(page, { name: 'song.wav', mimeType: 'audio/wav', buffer: song });
  await tab(page, 'Vocals');
  await page.getByTestId('vocal-mode-classic').click();
  const wav = await exportWav(page);
  const level = (freq: number) => toneLevel(wav.data[0], wav.sampleRate, freq, 0.5, 2.5);
  expect(level(440)).toBeLessThan(0.01); // was 0.3
  expect(level(880)).toBeGreaterThan(0.05);
  expect(level(660)).toBeGreaterThan(0.05);
});

test('normalising to -14 LUFS reaches the target and the limiter keeps the peaks under -1 dB', async ({ page }) => {
  // A quiet tone with a 1 ms click every second: lifting the loudness to -14 LUFS would push the clicks over 0 dBFS.
  const clicky = makeWav(6, (t) => sine(300, 0.05)(t) + (t % 1 < 0.001 ? 0.4 : 0));
  await openStudio(page, { name: 'clicky.wav', mimeType: 'audio/wav', buffer: clicky });
  await tab(page, 'Export');
  await page.getByTestId('normalize').check();
  const wav = await exportWav(page);
  await expect(page.getByTestId('export-result')).toBeVisible();
  const loudness = parseFloat((await page.getByTestId('resultLoudness').innerText()).replace(' LUFS', ''));
  expect(loudness).toBeGreaterThan(-16);
  expect(loudness).toBeLessThan(-12);
  expect(20 * Math.log10(peakOf(wav.data))).toBeLessThanOrEqual(-0.9);
});

test('exports 24-bit WAV and MP3 files', async ({ page }) => {
  await openStudio(page, a440);
  await tab(page, 'Export');
  await page.getByTestId('export-format-wav').click();
  await page.getByTestId('export-bits-24').click();
  const [wavDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-start').click()]);
  expect(wavDownload.suggestedFilename()).toBe('a440-cdc.wav');
  expect(parseWav(fs.readFileSync((await wavDownload.path())!)).bits).toBe(24);

  await page.getByTestId('export-format-mp3').click();
  await page.getByTestId('export-bitrate-128').click();
  const [mp3Download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByTestId('export-start').click()]);
  expect(mp3Download.suggestedFilename()).toBe('a440-cdc.mp3');
  const mp3 = fs.readFileSync((await mp3Download.path())!);
  // 4 s at 128 kbps is about 64 kB, and the file starts with an MP3 frame sync or an ID3 / Xing tag.
  expect(mp3.length).toBeGreaterThan(40_000);
  expect(mp3.length).toBeLessThan(90_000);
  const decoded = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ctx = new OfflineAudioContext(2, 44100, 44100);
    const buffer = await ctx.decodeAudioData(bytes.buffer);
    return { duration: buffer.duration };
  }, mp3.toString('base64'));
  expect(decoded.duration).toBeGreaterThan(3.8);
  expect(decoded.duration).toBeLessThan(4.3);
});

test('detects the key and the tempo of a simple track, and shows the key after transposing', async ({ page }) => {
  // C major triad notes (C4 E4 G4 C5) in a steady pattern with a low kick on every beat: 120 BPM, key C.
  const notes = [261.63, 329.63, 392.0, 523.25];
  const track = makeWav(24, (t) => {
    const beat = Math.floor(t / 0.5);
    const inBeat = t - beat * 0.5;
    const note = notes[beat % notes.length];
    const env = Math.exp(-inBeat * 4);
    const kick = inBeat < 0.08 ? Math.sin(2 * Math.PI * 70 * inBeat) * Math.exp(-inBeat * 45) * 0.9 : 0;
    return 0.35 * env * Math.sin(2 * Math.PI * note * t) + kick;
  }, 22050);
  await openStudio(page, { name: 'groove.wav', mimeType: 'audio/wav', buffer: track });
  await tab(page, 'Pitch & speed');
  await expect(page.getByTestId('key-value')).toHaveText(/^(C|Am)$/, { timeout: 30_000 });
  const bpm = Number(await page.getByTestId('bpm-value').innerText());
  expect([60, 120, 240].some((expected) => Math.abs(bpm - expected) <= 3)).toBe(true);
  await setRange(page.getByTestId('pitch'), 2);
  await expect(page.getByTestId('key-now')).toContainText(/D|Bm/);
});

for (const locale of ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az']) {
  test(`shows translated text (no raw keys) in every tab: ${locale}`, async ({ page }) => {
    await page.goto(`/${locale}/dashboard/tools/audio-studio`);
    await page.getByTestId('file-input').setInputFiles(a440);
    await page.getByTestId('studio').waitFor({ timeout: 30_000 });
    const tabs = await page.getByRole('tab').all();
    expect(tabs).toHaveLength(5);
    // A missing key renders as the key itself, e.g. "tone.pitch" or "export.stage.render".
    const rawKey = /(?:drop|errors|transport|tabs|edit|tone|eq|vocals|export|chips)\.[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*/;
    for (const tabButton of tabs) {
      await tabButton.click();
      const text = await page.getByTestId('studio').innerText();
      expect(text).not.toMatch(rawKey);
    }
    expect(await page.locator('h1').innerText()).not.toMatch(rawKey);
  });
}

test('rejects a file that is not audio and a recording that is too long', async ({ page }) => {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByTestId('file-input').setInputFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not audio at all') });
  await expect(page.getByTestId('load-error')).toContainText('cannot be opened');
  // 16 minutes of 8 kHz mono 16-bit silence is only ~15 MB, but over the 15 minute limit.
  const long = makeWav(16 * 60, () => 0, 8000, 1);
  await page.getByTestId('file-input').setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer: long });
  await expect(page.getByTestId('load-error')).toContainText('too long');
});

test('selecting by dragging on the waveform fills the selection read-out', async ({ page }) => {
  await openStudio(page, a440);
  await expect.poll(() => page.getByTestId('waveform').evaluate((host) => !!host.firstElementChild?.shadowRoot?.querySelector('canvas'))).toBe(true);
  const box = (await page.getByTestId('waveform').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.25, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('trim')).toBeEnabled();
  await expect(page.getByTestId('selection-readout')).toContainText('0:02.0');
});
});
