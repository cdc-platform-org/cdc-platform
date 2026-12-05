/**
 * Musical key detection (own implementation; the usual library, essentia.js, is AGPL): the track is folded into a
 * 12-bin chroma vector (energy per pitch class between 110 Hz and 2 kHz over evenly spaced frames) and matched with the
 * Krumhansl-Kessler major / minor profiles in all 12 rotations (Pearson correlation).
 * Pure functions, safe in a Web Worker (workers/analysis.worker.ts). Not here: BPM (bpm.ts).
 * Honest limits: a key is a statistical guess; relative major/minor pairs (C vs Am) can swap, so the UI shows the
 * confidence and lets the user correct it.
 */
import { fft } from './fft';
import type { KeyMode, MusicalKey } from './units';

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export interface KeyEstimate {
  key: MusicalKey;
  /** Pearson correlation of the best match, -1..1. */
  score: number;
  /** 0..1: how clearly the best key beats the runner-up. */
  confidence: number;
}

const FRAME = 4096;
const MAX_FRAMES = 500;
const TARGET_RATE = 11025;

/** Averages `factor` neighbouring samples (a crude low-pass + decimation; enough below 4 kHz). */
function decimate(mono: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return mono;
  const out = new Float32Array(Math.floor(mono.length / factor));
  for (let i = 0; i < out.length; i += 1) {
    let sum = 0;
    for (let j = 0; j < factor; j += 1) sum += mono[i * factor + j];
    out[i] = sum / factor;
  }
  return out;
}

export function chromaOf(mono: Float32Array, sampleRate: number): Float64Array {
  const factor = Math.max(1, Math.floor(sampleRate / TARGET_RATE));
  const data = decimate(mono, factor);
  const rate = sampleRate / factor;
  const chroma = new Float64Array(12);
  if (data.length < FRAME) return chroma;
  const hann = new Float64Array(FRAME);
  for (let i = 0; i < FRAME; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
  const lo = Math.ceil((110 * FRAME) / rate);
  const hi = Math.min(FRAME / 2 - 1, Math.floor((2000 * FRAME) / rate));
  const binPc = new Int8Array(FRAME / 2);
  for (let k = lo; k <= hi; k += 1) binPc[k] = (((Math.round(12 * Math.log2((k * rate) / FRAME / 440) + 69) % 12) + 12) % 12);
  const available = Math.floor((data.length - FRAME) / (FRAME / 2)) + 1;
  const frames = Math.min(available, MAX_FRAMES);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  for (let f = 0; f < frames; f += 1) {
    const start = frames === 1 ? 0 : Math.floor((f * (data.length - FRAME)) / (frames - 1));
    for (let i = 0; i < FRAME; i += 1) { re[i] = data[start + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    const frameChroma = new Float64Array(12);
    let total = 0;
    for (let k = lo; k <= hi; k += 1) {
      const mag = Math.hypot(re[k], im[k]);
      frameChroma[binPc[k]] += mag;
      total += mag;
    }
    if (total <= 0) continue; // silent frame
    for (let pc = 0; pc < 12; pc += 1) chroma[pc] += frameChroma[pc] / total;
  }
  return chroma;
}

function pearson(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i += 1) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i += 1) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Best key for a chroma vector; null if the vector is empty (silence). */
export function keyFromChroma(chroma: ArrayLike<number>): KeyEstimate | null {
  let any = false;
  for (let i = 0; i < 12; i += 1) if (chroma[i] > 0) any = true;
  if (!any) return null;
  const scores: { key: MusicalKey; r: number }[] = [];
  for (let tonic = 0; tonic < 12; tonic += 1) {
    for (const mode of ['major', 'minor'] as KeyMode[]) {
      const profile = mode === 'major' ? MAJOR : MINOR;
      const rotated = new Array<number>(12);
      for (let i = 0; i < 12; i += 1) rotated[(i + tonic) % 12] = profile[i];
      scores.push({ key: { pitchClass: tonic, mode }, r: pearson(chroma, rotated) });
    }
  }
  scores.sort((x, y) => y.r - x.r);
  const confidence = Math.min(1, Math.max(0, (scores[0].r - scores[1].r) * 6));
  return { key: scores[0].key, score: scores[0].r, confidence };
}

export function detectKey(mono: Float32Array, sampleRate: number): KeyEstimate | null {
  return keyFromChroma(chromaOf(mono, sampleRate));
}
