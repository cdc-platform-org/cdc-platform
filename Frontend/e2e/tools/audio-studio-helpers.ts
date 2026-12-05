/**
 * Test helpers for the Audio Studio e2e: synthesises WAV fixtures (no binary files in the repo), reads WAVs back and measures
 * frequency / level, and drives the range sliders (Playwright cannot `fill` a range input).
 */
import type { Locator, Page } from '@playwright/test';

export interface Tone { freq: number; amp: number; pan?: 'left' | 'right' | 'center' }

/** 16-bit PCM WAV. `signal(t, channel)` returns the sample value (-1..1) at time t seconds for channel 0 / 1. */
export function makeWav(seconds: number, signal: (t: number, channel: number) => number, sampleRate = 44100, channels = 2): Buffer {
  const frames = Math.round(seconds * sampleRate);
  const data = Buffer.alloc(44 + frames * channels * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + frames * channels * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(channels, 22); data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * channels * 2, 28); data.writeUInt16LE(channels * 2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(frames * channels * 2, 40);
  let at = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      const v = Math.max(-1, Math.min(1, signal(i / sampleRate, c)));
      data.writeInt16LE(Math.round(v * 32767), at);
      at += 2;
    }
  }
  return data;
}

export const sine = (freq: number, amp: number) => (t: number) => amp * Math.sin(2 * Math.PI * freq * t);

export interface ParsedWav { sampleRate: number; channels: number; bits: number; frames: number; data: Float32Array[] }

export function parseWav(buffer: Buffer): ParsedWav {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF') throw new Error('not a RIFF file');
  const channels = buffer.readUInt16LE(22);
  const sampleRate = buffer.readUInt32LE(24);
  const bits = buffer.readUInt16LE(34);
  const bytes = bits / 8;
  const dataBytes = buffer.readUInt32LE(40);
  const frames = Math.floor(dataBytes / (channels * bytes));
  const data = Array.from({ length: channels }, () => new Float32Array(frames));
  let at = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      data[c][i] = bits === 16 ? buffer.readInt16LE(at) / 32768 : buffer.readIntLE(at, 3) / 8388608;
      at += bytes;
    }
  }
  return { sampleRate, channels, bits, frames, data };
}

/** Frequency from zero crossings of the window [fromSec, toSec). Good to about 1 % for a clean sine. */
export function dominantFrequency(channel: Float32Array, sampleRate: number, fromSec: number, toSec: number): number {
  const from = Math.floor(fromSec * sampleRate);
  const to = Math.min(channel.length, Math.floor(toSec * sampleRate));
  let crossings = 0;
  for (let i = from + 1; i < to; i += 1) if (channel[i - 1] <= 0 && channel[i] > 0) crossings += 1;
  return crossings / ((to - from) / sampleRate);
}

/**
 * Goertzel amplitude of a tone in the window. The pitch engine keeps a pure tone only to about 0.1 % (1.5 cents), and a
 * Goertzel filter over seconds is sharper than that, so the strongest result within +-2 Hz of `freq` is returned.
 */
export function toneLevel(channel: Float32Array, sampleRate: number, freq: number, fromSec: number, toSec: number): number {
  const from = Math.floor(fromSec * sampleRate);
  const to = Math.min(channel.length, Math.floor(toSec * sampleRate));
  const n = to - from;
  let best = 0;
  for (let f = freq - 2; f <= freq + 2; f += 0.25) {
    const coeff = 2 * Math.cos((2 * Math.PI * f) / sampleRate);
    let s1 = 0, s2 = 0;
    for (let i = from; i < to; i += 1) { const s = channel[i] + coeff * s1 - s2; s2 = s1; s1 = s; }
    best = Math.max(best, (2 * Math.sqrt(s1 * s1 + s2 * s2 - coeff * s1 * s2)) / n);
  }
  return best;
}

export function peakOf(channels: Float32Array[]): number {
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i += 1) peak = Math.max(peak, Math.abs(c[i]));
  return peak;
}

/** Sets a range input the way a user drag would (React listens to the native `input` event). */
export async function setRange(slider: Locator, value: number): Promise<void> {
  await slider.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, String(v));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

export async function openStudio(page: Page, wav: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await page.goto('/en/dashboard/tools/audio-studio');
  await page.getByTestId('file-input').setInputFiles(wav);
  await page.getByTestId('studio').waitFor({ timeout: 30_000 });
}
