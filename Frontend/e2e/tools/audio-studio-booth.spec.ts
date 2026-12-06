/**
 * Vocal Booth in a real browser with Chromium's fake microphone (it plays a WAV file as the microphone signal):
 * choose a backing track, allow the microphone, record a take over the backing, preview, and export the combined mix
 * to WAV. Also the denied-microphone message. The microphone file holds a 880 Hz tone, the backing a 220 Hz tone, so the
 * exported mix must contain both. Timing alignment is covered by the Node tests of the recorder core and the latency maths.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { mockTools } from './fixtures';
import { makeWav, parseWav, setRange, sine, toneLevel } from './audio-studio-helpers';

const micFile = path.join(os.tmpdir(), 'cdc-audio-studio-fake-mic.wav');
fs.writeFileSync(micFile, makeWav(4, sine(880, 0.4), 48000, 1));
const backing = { name: 'Backing.wav', mimeType: 'audio/wav', buffer: makeWav(6, sine(220, 0.3), 44100) };

// Top level on purpose: launch options force a new worker, which Playwright refuses inside a describe group.
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${micFile}`] },
});

test.describe('Vocal Booth', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });

  test('records a take over the backing and exports the combined mix', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/en/dashboard/tools/audio-studio');
    await page.getByRole('radio', { name: 'Vocal booth' }).click();
    await expect(page.getByTestId('booth-export-hint')).toHaveCount(0);
    await page.getByTestId('booth-backing-file').setInputFiles(backing);
    await expect(page.getByTestId('vocal-booth')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('booth-export-hint')).toBeVisible();

    await page.getByTestId('booth-enable-mic').click();
    await expect(page.getByTestId('booth-level')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('booth-latency')).toContainText('Estimated delay');

    await page.getByTestId('booth-countdown').uncheck();
    await page.getByTestId('booth-record').click();
    await expect(page.getByTestId('booth-recording')).toBeVisible();
    await page.waitForTimeout(2500);
    await page.getByTestId('booth-stop').click();
    await expect(page.getByTestId('booth-take')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('booth-take')).toContainText('Your take: 0:02');

    // Turn the effects up a little, set a manual offset, then preview starts and stops.
    await setRange(page.getByTestId('booth-offset'), 40);
    await expect(page.getByTestId('booth-offset-value')).toContainText('+40');
    await page.getByTestId('booth-preview').click();
    await expect(page.getByTestId('booth-preview')).toContainText('Stop');
    await page.getByTestId('booth-preview').click();
    await expect(page.getByTestId('booth-preview')).toContainText('Hear the take');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('booth-mix-start').click()]);
    const wav = parseWav(fs.readFileSync((await download.path())!));
    expect(wav.frames / wav.sampleRate).toBeGreaterThan(5.8);
    // The backing (220 Hz) runs the whole song; the voice (880 Hz) is in it somewhere.
    expect(toneLevel(wav.data[0], wav.sampleRate, 220, 0.2, 5.5)).toBeGreaterThan(0.1);
    let voice = 0;
    for (let from = 0; from < 5; from += 1) voice = Math.max(voice, toneLevel(wav.data[0], wav.sampleRate, 880, from, from + 1));
    expect(voice).toBeGreaterThan(0.05);
  });

  test('discarding the take removes the export controls again', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/en/dashboard/tools/audio-studio');
    await page.getByRole('radio', { name: 'Vocal booth' }).click();
    await page.getByTestId('booth-backing-file').setInputFiles(backing);
    await page.getByTestId('booth-enable-mic').click();
    await expect(page.getByTestId('booth-level')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('booth-countdown').uncheck();
    await page.getByTestId('booth-record').click();
    await page.waitForTimeout(1200);
    await page.getByTestId('booth-stop').click();
    await expect(page.getByTestId('booth-take')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('booth-discard').click();
    await expect(page.getByTestId('booth-take')).toHaveCount(0);
    await expect(page.getByTestId('booth-export-hint')).toBeVisible();
  });
});

test.describe('Vocal Booth without a microphone permission', () => {
  test.beforeEach(async ({ page }) => {
    await mockTools(page);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    });
  });

  test('explains that access was refused', async ({ page }) => {
    await page.goto('/en/dashboard/tools/audio-studio');
    await page.getByRole('radio', { name: 'Vocal booth' }).click();
    await page.getByTestId('booth-backing-file').setInputFiles(backing);
    await page.getByTestId('booth-enable-mic').click();
    await expect(page.getByTestId('booth-mic-error')).toContainText('refused');
    await expect(page.getByTestId('booth-record')).toBeVisible();
  });
});
