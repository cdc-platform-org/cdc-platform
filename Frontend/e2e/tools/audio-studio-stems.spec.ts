/**
 * Pro Stem mixer, in a real browser, with synthesised stems (no binary fixtures): auto-assignment of files to tracks,
 * Solo / Mute / volume / pan, the quick-mix presets, and the stem-aware key change. The key change is checked on the
 * exported mix: drums come out bit-for-bit unchanged and on time, the keys move to the new pitch, the bass keeps its level,
 * and the shifted stems stay sample-aligned with the drums (the stretcher's own delay is cancelled).
 */
import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockTools } from './fixtures';
import { dominantFrequency, makeWav, parseWav, peakOf, setRange, toneLevel } from './audio-studio-helpers';

const RATE = 44100;
const SECONDS = 4;
/** Drum hits at these seconds: a short decaying noise burst (deterministic, so the same samples every run). */
const HITS = [0.5, 1.5, 2.5, 3.5];
const burst = (t: number): number => {
  for (const hit of HITS) {
    const dt = t - hit;
    if (dt >= 0 && dt < 0.03) return 0.6 * Math.exp(-dt * 120) * Math.sin(2 * Math.PI * 180 * dt + 40 * Math.sin(dt * 900));
  }
  return 0;
};
/** The keys play a 440 Hz tone for 0.4 s at every drum hit. */
const gatedKeys = (t: number): number => (HITS.some((hit) => t >= hit && t < hit + 0.4) ? 0.4 * Math.sin(2 * Math.PI * 440 * t) : 0);

const stems = [
  { name: 'Song (Drums).wav', mimeType: 'audio/wav', buffer: makeWav(SECONDS, burst, RATE) },
  { name: 'Song (Bass).wav', mimeType: 'audio/wav', buffer: makeWav(SECONDS, (t) => 0.5 * Math.sin(2 * Math.PI * 55 * t), RATE) },
  { name: 'Song (Keys).wav', mimeType: 'audio/wav', buffer: makeWav(SECONDS, gatedKeys, RATE) },
];

async function openMixer(page: Page) {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByRole('radio', { name: 'Pro stem mixer' }).click();
  await page.getByTestId('stem-files').setInputFiles(stems);
  await expect(page.getByTestId('stem-assign-0')).toHaveValue('drums');
  await expect(page.getByTestId('stem-assign-1')).toHaveValue('bass');
  await expect(page.getByTestId('stem-assign-2')).toHaveValue('keys');
  await page.getByTestId('stem-open').click();
  await expect(page.getByTestId('stem-mixer')).toBeVisible({ timeout: 30_000 });
}

async function exportMix(page: Page): Promise<ReturnType<typeof parseWav>> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('mix-start').click()]);
  return parseWav(fs.readFileSync((await download.path())!));
}

/** First sample (in seconds) at or after `fromSec` whose envelope passes `threshold`. */
function onsetAfter(channel: Float32Array, rate: number, fromSec: number, threshold: number): number {
  for (let i = Math.floor(fromSec * rate); i < channel.length; i += 1) if (Math.abs(channel[i]) > threshold) return i / rate;
  return -1;
}

test.describe('Pro stem mixer', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });

  test('assigns files to tracks, shows rows with Solo / Mute / volume / pan and never uploads', async ({ page }) => {
    const uploads: number[] = [];
    page.on('request', (request) => { const body = request.postDataBuffer(); if (body && body.length > 4096) uploads.push(body.length); });
    await openMixer(page);
    for (const key of ['drums', 'bass', 'keys']) {
      const row = page.getByTestId(`stem-row-${key}`);
      await expect(row).toBeVisible();
      for (const control of ['solo', 'mute', 'volume', 'pan']) await expect(page.getByTestId(`${control}-${key}`)).toBeVisible();
    }
    await expect(page.getByTestId('stem-row-guitar')).toHaveCount(0);
    await expect(page.getByTestId('missing-stems')).toContainText('Lead vocals');
    await expect(page.getByTestId('stem-time')).toContainText('/ 0:04.0');
    expect(uploads).toEqual([]);
  });

  test('presets mute the right stems and the solo / mute buttons report their state', async ({ page }) => {
    await openMixer(page);
    await page.getByTestId('preset-rhythm').click();
    for (const key of ['drums', 'bass', 'keys']) await expect(page.getByTestId(`mute-${key}`)).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('preset-cleanMinus').click();
    await expect(page.getByTestId('preset-cleanMinus')).toHaveAttribute('aria-pressed', 'true');
    // A cappella and orchestral have nothing to play for this song, so they are disabled.
    await expect(page.getByTestId('preset-acapella')).toBeDisabled();
    await expect(page.getByTestId('preset-orchestral')).toBeDisabled();
    await page.getByTestId('solo-bass').click();
    await expect(page.getByTestId('solo-bass')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('preset-cleanMinus')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('mute-drums').click();
    await expect(page.getByTestId('mute-drums')).toHaveAttribute('aria-pressed', 'true');
  });

  test('plays, pauses and moves the playhead', async ({ page }) => {
    await openMixer(page);
    await page.getByTestId('stem-play').click();
    await expect(page.getByTestId('stem-play')).toHaveAttribute('aria-label', 'Pause');
    await expect.poll(async () => (await page.getByTestId('stem-time').innerText()).startsWith('0:00.0 ')).toBe(false);
    await page.getByTestId('stem-play').click();
    await expect(page.getByTestId('stem-play')).toHaveAttribute('aria-label', 'Play');
    await page.getByTestId('wave-drums').click();
    await expect(page.getByTestId('stem-time')).toContainText('0:02.');
  });

  test('exports the mix: muting a stem removes it, volume and solo shape the result', async ({ page }) => {
    await openMixer(page);
    await page.getByTestId('mute-bass').click();
    const wav = await exportMix(page);
    expect(wav.sampleRate).toBe(RATE);
    expect(wav.frames / RATE).toBeCloseTo(SECONDS, 1);
    expect(toneLevel(wav.data[0], RATE, 55, 0.2, 3.9)).toBeLessThan(0.01); // bass is gone
    expect(toneLevel(wav.data[0], RATE, 440, 0.55, 0.85)).toBeGreaterThan(0.3); // keys are there at 0.4
    // Solo drums: the keys' tone disappears.
    await page.getByTestId('mute-bass').click();
    await page.getByTestId('solo-drums').click();
    const solo = await exportMix(page);
    expect(toneLevel(solo.data[0], RATE, 440, 0.55, 0.85)).toBeLessThan(0.01);
    expect(peakOf(solo.data)).toBeGreaterThan(0.2);
  });

  test('stem-aware key change: drums untouched and on time, keys shifted, bass keeps its level, all stems aligned', async ({ page }) => {
    test.setTimeout(120_000);
    await openMixer(page);

    // Reference exports at the original key: drums alone and bass alone.
    await soloOnly(page, 'drums');
    const drumsBefore = await exportMix(page);
    await soloOnly(page, 'bass');
    const bassBefore = toneLevel((await exportMix(page)).data[0], RATE, 55, 0.5, 3.5);
    expect(bassBefore).toBeGreaterThan(0.4);

    // Key +2: wait for the render.
    await setRange(page.getByTestId('stem-key'), 2);
    await expect(page.getByTestId('pitch-status')).toContainText('Rendering', { timeout: 10_000 });
    await expect(page.getByTestId('pitch-status')).not.toContainText('Rendering', { timeout: 60_000 });

    // Drums: the same samples as before (16-bit dither is the only difference allowed), and the same length.
    await soloOnly(page, 'drums');
    const drumsAfter = await exportMix(page);
    expect(drumsAfter.frames).toBe(drumsBefore.frames);
    let maxDiff = 0;
    for (let i = 0; i < drumsBefore.frames; i += 1) maxDiff = Math.max(maxDiff, Math.abs(drumsBefore.data[0][i] - drumsAfter.data[0][i]));
    expect(maxDiff).toBeLessThanOrEqual(2.5 / 32768);

    // Keys: 440 Hz -> 493.9 Hz (+2 semitones).
    await soloOnly(page, 'keys');
    const keys = (await exportMix(page)).data[0];
    const keysHz = dominantFrequency(keys, RATE, 0.62, 0.82);
    expect(keysHz).toBeGreaterThan(440 * 1.10);
    expect(keysHz).toBeLessThan(440 * 1.14);

    // Bass: moved up two semitones but with its full level (no thinning).
    await soloOnly(page, 'bass');
    const bassNow = toneLevel((await exportMix(page)).data[0], RATE, 55 * Math.pow(2, 2 / 12), 0.5, 3.5);
    expect(bassNow).toBeGreaterThan(bassBefore * 0.8);
    expect(bassNow).toBeLessThan(bassBefore * 1.2);

    // The shifted keys start together with the drum hit (the stretcher's delay is cancelled).
    const hitAt = onsetAfter(drumsAfter.data[0], RATE, 1.4, 0.05);
    const keysOn = onsetAfter(keys, RATE, 0.95, 0.2);
    console.log(`alignment: drum hit at ${hitAt.toFixed(4)} s, keys reach half level at ${keysOn.toFixed(4)} s`);
    expect(Math.abs(keysOn - hitAt)).toBeLessThan(0.02);
  });

  test('speed change keeps the key and re-times every stem including the drums', async ({ page }) => {
    test.setTimeout(120_000);
    await openMixer(page);
    await setRange(page.getByTestId('stem-speed'), 2);
    await expect(page.getByTestId('pitch-status')).toContainText('Rendering', { timeout: 10_000 });
    await expect(page.getByTestId('pitch-status')).not.toContainText('Rendering', { timeout: 60_000 });
    await expect(page.getByTestId('stem-time')).toContainText('/ 0:02.0');
    await soloOnly(page, 'keys');
    const wav = await exportMix(page);
    expect(wav.frames / RATE).toBeCloseTo(SECONDS / 2, 1);
    // Keys at double speed keep their pitch: still about 440 Hz, and the hits are now at 0.25, 0.75 ... s.
    const hz = dominantFrequency(wav.data[0], RATE, 0.3, 0.42);
    console.log(`speed2 keys: zc=${hz.toFixed(0)} L440=${toneLevel(wav.data[0], RATE, 440, 0.3, 0.42).toFixed(3)} L880=${toneLevel(wav.data[0], RATE, 880, 0.3, 0.42).toFixed(3)} peak=${peakOf(wav.data).toFixed(3)} onset=${onsetAfter(wav.data[0], RATE, 0, 0.2).toFixed(4)}`);
    expect(hz).toBeGreaterThan(440 * 0.97);
    expect(hz).toBeLessThan(440 * 1.03);
    await soloOnly(page, 'drums');
    const drums = (await exportMix(page)).data[0];
    expect(Math.abs(onsetAfter(drums, RATE, 0.1, 0.05) - 0.25)).toBeLessThan(0.01);
  });
});

test.describe('chords', () => {
  test.beforeEach(async ({ page }) => { await mockTools(page); });
  const progression = [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]];
  const roots = [55, 43.65, 65.41, 49];
  const note = (hz: number, t: number) => [1, 2, 3, 4].reduce((sum, k) => sum + Math.sin(2 * Math.PI * hz * k * t) / k, 0) * 0.1;
  const chordStems = [
    { name: 'Chords (Keys).wav', mimeType: 'audio/wav', buffer: makeWav(10, (t) => progression[Math.min(3, Math.floor(t / 2.5))].reduce((sum, hz) => sum + note(hz, t), 0), RATE, 1) },
    { name: 'Chords (Bass).wav', mimeType: 'audio/wav', buffer: makeWav(10, (t) => 0.4 * Math.sin(2 * Math.PI * roots[Math.min(3, Math.floor(t / 2.5))] * t), RATE, 1) },
  ];

  test('shows the chord lane, follows the playhead and transposes the names with the key change', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/en/dashboard/tools/audio-studio');
    await page.getByRole('radio', { name: 'Pro stem mixer' }).click();
    await page.getByTestId('stem-files').setInputFiles(chordStems);
    await page.getByTestId('stem-open').click();
    await expect(page.getByTestId('chord-block')).toHaveCount(4, { timeout: 30_000 });
    await expect(page.getByTestId('chord-now')).toHaveText('Am');
    await expect(page.getByTestId('chord-next')).toHaveText('F');
    // Click the lane's neighbour waveform at 60 %: 6 s is inside the C chord.
    await page.getByTestId('wave-keys').click({ position: { x: (await page.getByTestId('wave-keys').boundingBox())!.width * 0.6, y: 10 } });
    await expect(page.getByTestId('chord-now')).toHaveText('C');
    // Key +2: the lane reads Bm, Gb... spelled for the new key: A minor -> B minor, F -> G, C -> D, G -> A.
    await setRange(page.getByTestId('stem-key'), 2);
    await expect(page.getByTestId('pitch-status')).not.toContainText('Rendering', { timeout: 60_000 });
    await expect(page.getByTestId('chord-now')).toHaveText('D');
    await page.getByTestId('wave-keys').click({ position: { x: 5, y: 10 } });
    await expect(page.getByTestId('chord-now')).toHaveText('Bm');
  });
});

/** Solos exactly one stem (turns the other solos off). */
async function soloOnly(page: Page, key: string): Promise<void> {
  for (const other of ['drums', 'bass', 'keys']) {
    const button = page.getByTestId(`solo-${other}`);
    const pressed = (await button.getAttribute('aria-pressed')) === 'true';
    if (pressed !== (other === key)) await button.click();
  }
}
