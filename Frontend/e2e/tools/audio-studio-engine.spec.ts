/**
 * The audio engine's two safety nets, in a real browser:
 *   1. A worklet that never starts (an old Safari, a locked-down browser) must not keep the studio "busy": after 10 seconds the
 *      studio opens without key / speed changes and says so, in every language. If the essential worklets fail, the file
 *      dropzone comes back with an error instead.
 *   2. True bypass: at 0 semitones and 1.0x the audio never goes through the stretcher. The export is the original sample for
 *      sample (the stretcher alone is measurably not), and the live player does not even load the stretch engine's copy of the
 *      audio until a key or speed change asks for it.
 * The pure rules are in audio-studio-bypass-unit.spec.ts. Synthesised fixtures only; APIs are mocked (fixtures.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { mockTools } from './fixtures';
import { makeWav, openStudio, parseWav, setRange, sine } from './audio-studio-helpers';

const LOCALES = ['en', 'ka', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;
const a440 = { name: 'a440.wav', mimeType: 'audio/wav', buffer: makeWav(4, sine(440, 0.5)) };
const longA440 = { name: 'long.wav', mimeType: 'audio/wav', buffer: makeWav(30, sine(440, 0.5)) };

const messages = (lang: string, file: string): Record<string, Record<string, string>> =>
  JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/locales', lang, `${file}.json`), 'utf-8'));

const tab = (page: Page, index: number) => page.getByRole('tab').nth(index).click();
const TAB = { edit: 0, tone: 1, export: 4 } as const;

type Break = 'hang' | 'reject';
/** Makes the stretch engine's worklet module (loaded from a blob: URL) never settle, or fail at once. */
async function breakStretch(page: Page, how: Break) {
  await page.addInitScript((mode) => {
    const original = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = function (url: string | URL, options?: WorkletOptions) {
      if (String(url).startsWith('blob:')) return mode === 'hang' ? new Promise<void>(() => undefined) : Promise.reject(new DOMException('blocked', 'SecurityError'));
      return original.call(this, url, options);
    };
  }, how);
}

/** Same for the essential worklets (limiter, vocal remover): without them nothing can be played or exported. */
async function breakEssentialWorklets(page: Page, how: Break) {
  await page.addInitScript((mode) => {
    const original = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = function (url: string | URL, options?: WorkletOptions) {
      if (String(url).includes('/audio-worklets/limiter')) return mode === 'hang' ? new Promise<void>(() => undefined) : Promise.reject(new DOMException('blocked', 'SecurityError'));
      return original.call(this, url, options);
    };
  }, how);
}

async function exportWav(page: Page, bits24 = true): Promise<ReturnType<typeof parseWav>> {
  await tab(page, TAB.export);
  if (bits24) await page.getByTestId('export-bits-24').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-start').click()]);
  return parseWav(fs.readFileSync((await download.path())!));
}

/** Largest sample difference between two equally long recordings, over both channels. */
function maxDifference(a: ReturnType<typeof parseWav>, b: ReturnType<typeof parseWav>): number {
  let worst = 0;
  for (let c = 0; c < a.channels; c += 1) for (let i = 0; i < a.frames; i += 1) worst = Math.max(worst, Math.abs(a.data[c][i] - b.data[c][i]));
  return worst;
}

const readClock = async (page: Page) => (await page.getByTestId('time').innerText()).split('/')[0].trim();

test.describe('signed in', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });

  test.describe('a stretch engine that never starts', () => {
    test('loading ends after 10 seconds, the studio works without key and speed changes and explains why', async ({ page }) => {
      test.setTimeout(80_000);
      await breakStretch(page, 'hang');
      await page.goto('/en/dashboard/tools/audio-studio');
      const began = Date.now();
      await page.getByTestId('file-input').setInputFiles(a440);
      await expect(page.getByTestId('studio')).toBeVisible({ timeout: 40_000 });
      const waited = Date.now() - began;
      expect(waited).toBeGreaterThanOrEqual(9_000); // it really waited for the engine...
      expect(waited).toBeLessThan(20_000); // ...and did not wait for ever

      await tab(page, TAB.tone);
      await expect(page.getByTestId('stretch-unavailable')).toHaveText(messages('en', 'audioStudio').engine.stretchUnavailable);
      await expect(page.getByTestId('pitch')).toBeDisabled();
      await expect(page.getByTestId('speed')).toBeDisabled();
      await expect(page.getByTestId('tone-reset')).toBeDisabled();

      // The rest of the editor is fully usable: playback, and an export that is the original.
      await page.keyboard.press('Space');
      await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
      await expect.poll(() => readClock(page), { timeout: 10_000 }).not.toBe('0:00.0');
      await page.keyboard.press('Space');
      const exported = await exportWav(page);
      expect(exported.frames).toBe(parseWav(a440.buffer).frames);
      expect(maxDifference(exported, parseWav(a440.buffer))).toBeLessThan(1e-4);
    });

    test('a second file opens at once: the failure is remembered for the rest of the page', async ({ page }) => {
      test.setTimeout(80_000);
      await breakStretch(page, 'reject');
      await openStudio(page, a440);
      await tab(page, TAB.tone);
      await expect(page.getByTestId('stretch-unavailable')).toBeVisible();
      const began = Date.now();
      await page.getByTestId('file-input').setInputFiles({ ...a440, name: 'second.wav' });
      await expect(page.getByTestId('file-name')).toHaveText('second.wav', { timeout: 10_000 });
      expect(Date.now() - began).toBeLessThan(5_000);
      await expect(page.getByTestId('stretch-unavailable')).toBeVisible();
    });

    test('the stem mixer says the same and keeps its key and speed sliders off', async ({ page }) => {
      test.setTimeout(80_000);
      await breakStretch(page, 'reject');
      await openStudio(page, a440); // the editor finds out first; the mixer then knows without waiting
      await page.getByRole('radio', { name: 'Pro stem mixer' }).click();
      await page.getByTestId('stem-files').setInputFiles([
        { name: 'Song (Drums).wav', mimeType: 'audio/wav', buffer: makeWav(2, sine(180, 0.4)) },
        { name: 'Song (Bass).wav', mimeType: 'audio/wav', buffer: makeWav(2, sine(55, 0.4)) },
      ]);
      await page.getByTestId('stem-open').click();
      await expect(page.getByTestId('stem-mixer')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('stems-stretch-unavailable')).toHaveText(messages('en', 'audioStudioPro').stems.stretchUnavailable);
      await expect(page.getByTestId('stem-key')).toBeDisabled();
      await expect(page.getByTestId('stem-speed')).toBeDisabled();
      await page.getByTestId('stem-play').click(); // mixing itself still works
      await expect.poll(async () => (await page.getByTestId('stem-time').innerText()).startsWith('0:00.0')).toBe(false);
    });

    for (const lang of LOCALES) {
      test(`${lang}: the notice is translated`, async ({ page }) => {
        await breakStretch(page, 'reject');
        await page.goto(`/${lang}/dashboard/tools/audio-studio`);
        await page.getByTestId('file-input').setInputFiles(a440);
        await expect(page.getByTestId('studio')).toBeVisible({ timeout: 30_000 });
        await tab(page, TAB.tone);
        const expected = messages(lang, 'audioStudio').engine.stretchUnavailable;
        await expect(page.getByTestId('stretch-unavailable')).toHaveText(expected);
        if (lang !== 'en') expect(expected).not.toBe(messages('en', 'audioStudio').engine.stretchUnavailable);
        await expect(page.getByTestId('pitch')).toBeDisabled();
      });
    }
  });

  test.describe('essential worklets that never start', () => {
    test('the dropzone comes back with an error after 10 seconds, ready for another try', async ({ page }) => {
      test.setTimeout(80_000);
      await breakEssentialWorklets(page, 'hang');
      await page.goto('/en/dashboard/tools/audio-studio');
      const began = Date.now();
      await page.getByTestId('file-input').setInputFiles(a440);
      await expect(page.getByTestId('load-error')).toHaveText(messages('en', 'audioStudio').errors.ENGINE, { timeout: 40_000 });
      expect(Date.now() - began).toBeGreaterThanOrEqual(9_000);
      expect(Date.now() - began).toBeLessThan(20_000);
      await expect(page.getByTestId('studio')).toHaveCount(0);
      await expect(page.getByTestId('choose-file')).toBeEnabled(); // not "busy" any more
    });

    for (const lang of LOCALES) {
      test(`${lang}: the error is translated`, async ({ page }) => {
        await breakEssentialWorklets(page, 'reject');
        await page.goto(`/${lang}/dashboard/tools/audio-studio`);
        await page.getByTestId('file-input').setInputFiles(a440);
        const expected = messages(lang, 'audioStudio').errors.ENGINE;
        await expect(page.getByTestId('load-error')).toHaveText(expected, { timeout: 30_000 });
        if (lang !== 'en') expect(expected).not.toBe(messages('en', 'audioStudio').errors.ENGINE);
        await expect(page.getByTestId('choose-file')).toBeEnabled();
      });
    }
  });

  test.describe('true bypass', () => {
    test('an export at 0 semitones and 1.0x is the original, sample for sample', async ({ page }) => {
      await openStudio(page, a440);
      const exported = await exportWav(page);
      const original = parseWav(a440.buffer);
      expect(exported.sampleRate).toBe(original.sampleRate);
      expect(exported.frames).toBe(original.frames);
      expect(maxDifference(exported, original)).toBeLessThan(1e-5); // 24-bit rounding only
    });

    test('it stays the original after a key change is dragged back to 0', async ({ page }) => {
      await openStudio(page, a440);
      await tab(page, TAB.tone);
      await setRange(page.getByTestId('pitch'), 3);
      await setRange(page.getByTestId('speed'), 1.25);
      await setRange(page.getByTestId('pitch'), 0);
      await setRange(page.getByTestId('speed'), 1);
      const exported = await exportWav(page);
      expect(maxDifference(exported, parseWav(a440.buffer))).toBeLessThan(1e-5);
    });

    test('the stretcher on its own is not an identity (so the test above proves something)', async ({ page }) => {
      await page.goto('/en/dashboard/tools/audio-studio');
      const source = fs.readFileSync(path.join(__dirname, '../../node_modules/signalsmith-stretch/SignalsmithStretch.mjs'), 'utf-8');
      const relativeError = await page.evaluate(async (code) => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        const { default: SignalsmithStretch } = await import(/* webpackIgnore: true */ url);
        const rate = 44100;
        const frames = rate * 4;
        const input = Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate));
        const ctx = new OfflineAudioContext(2, frames, rate);
        const node = await SignalsmithStretch(ctx);
        node.connect(ctx.destination);
        await node.addBuffers([input, input]);
        await node.schedule({ output: 0, active: true, input: 0, rate: 1, semitones: 0, loopStart: 0, loopEnd: 0 });
        const out = (await ctx.startRendering()).getChannelData(0);
        let error = 0;
        let energy = 0;
        for (let i = 0; i < frames; i += 1) { error += (out[i] - input[i]) ** 2; energy += input[i] ** 2; }
        return Math.sqrt(error / energy);
      }, source);
      // The export above differs from the original by less than 1e-5 of full scale; the stretcher by a clearly larger share.
      expect(relativeError).toBeGreaterThan(1e-3);
    });

    /** Counts what the page sends to the stretch node and how many playing sources the player makes. */
    async function instrument(page: Page) {
      await page.addInitScript(() => {
        const log = { sources: 0, stretch: {} as Record<string, number> };
        (window as unknown as { __engineLog: typeof log }).__engineLog = log;
        const create = BaseAudioContext.prototype.createBufferSource;
        BaseAudioContext.prototype.createBufferSource = function (this: BaseAudioContext) {
          if (!(this instanceof OfflineAudioContext)) log.sources += 1;
          return create.call(this);
        };
        const post = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (this: MessagePort, data: unknown, ...rest: never[]) {
          if (Array.isArray(data) && typeof data[1] === 'string') log.stretch[data[1]] = (log.stretch[data[1]] ?? 0) + 1;
          return (post as (this: MessagePort, ...args: unknown[]) => void).call(this, data, ...rest);
        };
      });
    }
    const engineLog = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __engineLog: { sources: number; stretch: Record<string, number> } }).__engineLog }));
    const stretchCalls = async (page: Page, method: string) => (await engineLog(page)).stretch[method] ?? 0;

    test('playing at identity never uses the stretch engine; a key change loads it on demand and Reset frees it again', async ({ page }) => {
      test.setTimeout(60_000);
      await instrument(page);
      await openStudio(page, longA440);

      // Identity: played by a plain source, the stretch node is never given any audio or any schedule.
      await page.keyboard.press('Space');
      await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
      await expect.poll(() => readClock(page)).not.toBe('0:00.0');
      expect((await engineLog(page)).sources).toBeGreaterThanOrEqual(1);
      expect(await stretchCalls(page, 'addBuffers')).toBe(0);
      expect(await stretchCalls(page, 'schedule')).toBe(0);

      // A key change while playing hands over to the stretcher without stopping.
      await tab(page, TAB.tone);
      const before = await readClock(page);
      await setRange(page.getByTestId('pitch'), 3);
      await expect.poll(() => stretchCalls(page, 'addBuffers')).toBe(1);
      await expect.poll(() => stretchCalls(page, 'schedule')).toBeGreaterThan(0);
      await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
      await expect.poll(() => readClock(page)).not.toBe(before);

      // Reset goes back to the plain source and the stretch node's copy is dropped a few seconds later.
      const sourcesBefore = (await engineLog(page)).sources;
      const dropsBefore = await stretchCalls(page, 'dropBuffers');
      await page.getByTestId('tone-reset').click();
      await expect.poll(async () => (await engineLog(page)).sources).toBeGreaterThan(sourcesBefore);
      await expect.poll(() => stretchCalls(page, 'dropBuffers'), { timeout: 15_000 }).toBeGreaterThan(dropsBefore);
      const scheduled = await stretchCalls(page, 'schedule');
      await page.waitForTimeout(500);
      expect(await stretchCalls(page, 'schedule')).toBe(scheduled); // nothing more is sent to the stretcher
      await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
      await page.keyboard.press('Space');
    });

    test('a key change made while paused is heard from the first moment: the stretcher is used for the next play', async ({ page }) => {
      await instrument(page);
      await openStudio(page, a440);
      await tab(page, TAB.tone);
      await setRange(page.getByTestId('pitch'), -4);
      expect(await stretchCalls(page, 'addBuffers')).toBe(0); // nothing is loaded while nothing plays
      await page.keyboard.press('Space');
      await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Pause');
      await expect.poll(() => stretchCalls(page, 'addBuffers')).toBe(1);
      await expect.poll(() => stretchCalls(page, 'schedule')).toBeGreaterThan(0);
      await expect.poll(() => readClock(page)).not.toBe('0:00.0');
    });

    test('seeking, pausing and looping work on the plain source', async ({ page }) => {
      await instrument(page);
      await openStudio(page, longA440);
      await page.keyboard.press('Space');
      await expect.poll(() => readClock(page)).not.toBe('0:00.0');
      await page.keyboard.press('ArrowRight'); // +5 s while playing
      await expect.poll(async () => parseFloat((await readClock(page)).split(':')[1])).toBeGreaterThanOrEqual(5);
      await page.keyboard.press('Space');
      const paused = await readClock(page);
      await page.waitForTimeout(400);
      expect(await readClock(page)).toBe(paused); // it really stopped
      await page.keyboard.press('Home');
      await expect(page.getByTestId('time')).toContainText('0:00.0 / 0:30.0');
      expect(await stretchCalls(page, 'addBuffers')).toBe(0);
    });
  });
});
