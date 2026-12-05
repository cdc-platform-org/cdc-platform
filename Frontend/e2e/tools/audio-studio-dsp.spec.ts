/**
 * Audio Studio: DSP unit tests (no browser, no server). The Frontend has no unit-test runner, so these run in
 * Playwright's Node runner: `./node_modules/.bin/playwright test -c playwright.tools.config.ts audio-studio-dsp`.
 * The worklet files are `require`d from public/, so the code under test is the code that ships.
 */
import { test, expect } from '@playwright/test';
import { encodeWav } from '../../src/components/audioStudio/engine/wav';
import { integratedLoudness, samplePeakDb } from '../../src/components/audioStudio/engine/lufs';
import { detectKey } from '../../src/components/audioStudio/engine/keyDetect';
import { keyName, limiterLatencyFrames, transposeKey, formatSemitones, snap } from '../../src/components/audioStudio/engine/units';
import {
  History, buildWorkingChannels, cutSegments, mergeSegments, segmentsLength, sliceSegments,
} from '../../src/components/audioStudio/engine/project';
import { DEFAULT_PARAMS } from '../../src/components/audioStudio/engine/types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { LookaheadLimiterCore } = require('../../public/audio-worklets/limiter.worklet.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { VocalRemoverCore } = require('../../public/audio-worklets/vocal-remover.worklet.js');

const SR = 48000;
const sine = (freq: number, seconds: number, amp = 1, sr = SR, phase = 0) => {
  const out = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < out.length; i += 1) out[i] = amp * Math.sin(2 * Math.PI * freq * (i / sr) + phase);
  return out;
};
const rms = (data: Float32Array, from = 0, to = data.length) => {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += data[i] * data[i];
  return Math.sqrt(sum / Math.max(1, to - from));
};
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

function runLimiter(left: Float32Array, right: Float32Array, ceiling: number, bypass = false) {
  const core = new LookaheadLimiterCore(SR);
  const outL = new Float32Array(left.length);
  const outR = new Float32Array(right.length);
  for (let i = 0; i < left.length; i += 128) {
    const n = Math.min(128, left.length - i);
    core.process(left.subarray(i, i + n), right.subarray(i, i + n), outL.subarray(i, i + n), outR.subarray(i, i + n), n, ceiling, bypass);
  }
  return { outL, outR, latency: core.N as number };
}

function runRemover(left: Float32Array, right: Float32Array, mode: number) {
  const core = new VocalRemoverCore(SR);
  const outL = new Float32Array(left.length);
  const outR = new Float32Array(right.length);
  for (let i = 0; i < left.length; i += 128) {
    const n = Math.min(128, left.length - i);
    core.process(left.subarray(i, i + n), right.subarray(i, i + n), outL.subarray(i, i + n), outR.subarray(i, i + n), n, mode);
  }
  return { outL, outR };
}

test.describe('wav writer', () => {
  test('writes a valid 16-bit header and clamps', () => {
    const data = new Float32Array([0, 0.5, -0.5, 2, -2]);
    const buf = encodeWav([data, data], 44100, 16);
    const v = new DataView(buf);
    expect(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3))).toBe('RIFF');
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(5 * 2 * 2);
    expect(buf.byteLength).toBe(44 + 5 * 2 * 2);
    expect(v.getInt16(44 + 3 * 4, true)).toBeGreaterThanOrEqual(32766); // clamped 2.0 -> full scale
    expect(v.getInt16(44 + 4 * 4, true)).toBeLessThanOrEqual(-32767);
  });

  test('24-bit has the right size and byte layout', () => {
    const buf = encodeWav([new Float32Array([0.5])], 48000, 24);
    const v = new DataView(buf);
    expect(v.getUint16(34, true)).toBe(24);
    expect(buf.byteLength).toBe(44 + 3);
    const value = v.getUint8(44) | (v.getUint8(45) << 8) | (v.getUint8(46) << 16);
    expect(value).toBeGreaterThan(4_000_000);
    expect(value).toBeLessThan(4_400_000); // 0.5 * 8388607
  });
});

test.describe('loudness (LUFS)', () => {
  test('a stereo 997 Hz sine at -23 dBFS measures -23 LUFS (BS.1770 reference)', () => {
    const amp = Math.pow(10, -23 / 20);
    const ch = sine(997, 6, amp);
    expect(integratedLoudness([ch, ch], SR)).toBeCloseTo(-23, 1);
  });

  test('+6 dB of gain is +6 LU, and the result does not depend on the sample rate', () => {
    const a = sine(997, 6, 0.1);
    const b = sine(997, 6, 0.2);
    const la = integratedLoudness([a, a], SR);
    const lb = integratedLoudness([b, b], SR);
    expect(lb - la).toBeCloseTo(6.02, 1);
    const c = sine(997, 6, 0.1, 44100);
    expect(integratedLoudness([c, c], 44100)).toBeCloseTo(la, 1);
  });

  test('silence is -Infinity and the peak helper reports dBFS', () => {
    expect(integratedLoudness([new Float32Array(SR * 2)], SR)).toBe(-Infinity);
    expect(samplePeakDb([new Float32Array([0, 0.5, -0.25])])).toBeCloseTo(-6.02, 1);
  });
});

test.describe('limiter', () => {
  test('keeps every sample under the -1 dB ceiling, even for a +6 dB signal with bursts', () => {
    const ceiling = Math.pow(10, -1 / 20);
    const left = sine(220, 2, 2);
    const right = sine(330, 2, 2.0);
    for (let i = SR; i < SR + 200; i += 1) left[i] = 4 * (i % 2 ? 1 : -1); // a hard burst
    const { outL, outR } = runLimiter(left, right, ceiling);
    let peak = 0;
    for (let i = 0; i < outL.length; i += 1) peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
    expect(peak).toBeLessThanOrEqual(ceiling + 1e-6);
    expect(peak).toBeGreaterThan(ceiling * 0.95); // it limits, it does not squash
  });

  test('is transparent below the ceiling and only delays by its lookahead', () => {
    const quiet = sine(440, 1, 0.1);
    const { outL, latency } = runLimiter(quiet, quiet, 0.89);
    expect(latency).toBe(limiterLatencyFrames(SR)); // the exporter trims the render by this; the worklet must agree
    expect(latency).toBe(Math.round(0.005 * SR));
    for (let i = latency; i < outL.length; i += 1) expect(Math.abs(outL[i] - quiet[i - latency])).toBeLessThan(1e-6);
  });

  test('bypass delays without changing level', () => {
    const hot = sine(440, 0.5, 3);
    const { outL, latency } = runLimiter(hot, hot, 0.89, true);
    expect(Math.abs(outL[latency + 100] - hot[100])).toBeLessThan(1e-6);
  });
});

test.describe('vocal remover', () => {
  test('classic: a centred tone disappears, a side-only tone survives', () => {
    const tone = sine(1000, 1);
    const centre = runRemover(tone, tone, 1);
    expect(db(rms(centre.outL, SR / 2))).toBeLessThan(-90);
    const inverted = tone.map((x) => -x);
    const side = runRemover(tone, inverted, 1);
    expect(db(rms(side.outL, SR / 2))).toBeGreaterThan(-3.2); // amplitude 1 sine = -3 dB rms
  });

  test('keep bass: the centred 60 Hz bass stays while the centred 1 kHz voice goes', () => {
    const bass = sine(60, 1);
    const voice = sine(1000, 1);
    const b = runRemover(bass, bass, 2);
    const v = runRemover(voice, voice, 2);
    expect(db(rms(b.outL, SR / 2)) - db(rms(bass, SR / 2))).toBeGreaterThan(-2);
    expect(db(rms(v.outL, SR / 2)) - db(rms(voice, SR / 2))).toBeLessThan(-40);
  });

  test('vocal band: centred 1 kHz is cut, centred 50 Hz and side 1 kHz are kept', () => {
    const voice = sine(1000, 1);
    const bass = sine(50, 1);
    const cut = runRemover(voice, voice, 3);
    expect(db(rms(cut.outL, SR / 2)) - db(rms(voice, SR / 2))).toBeLessThan(-15);
    const kept = runRemover(bass, bass, 3);
    expect(db(rms(kept.outL, SR / 2)) - db(rms(bass, SR / 2))).toBeGreaterThan(-3);
    const inverted = voice.map((x) => -x);
    const side = runRemover(voice, inverted, 3);
    expect(db(rms(side.outL, SR / 2)) - db(rms(voice, SR / 2))).toBeGreaterThan(-1);
  });

  test('off passes the signal untouched', () => {
    const tone = sine(500, 0.2);
    const { outL } = runRemover(tone, tone, 0);
    for (let i = 0; i < tone.length; i += 1) expect(outL[i]).toBe(tone[i]);
  });
});

// Krumhansl-Kessler profiles, used here only to SYNTHESISE music in a known key.
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function synthMusic(tonic: number, minor: boolean, sr = 44100): Float32Array {
  const profile = minor ? KK_MINOR : KK_MAJOR;
  const unit = 0.25; // seconds per profile point
  const parts: Float32Array[] = [];
  for (let step = 0; step < 12; step += 1) {
    const pc = (tonic + step) % 12;
    const seconds = profile[step] * unit;
    const f0 = 440 * Math.pow(2, (60 + pc - 69) / 12);
    const note = new Float32Array(Math.round(seconds * sr));
    for (let h = 1; h <= 4; h += 1) {
      for (let i = 0; i < note.length; i += 1) note[i] += (0.3 / h) * Math.sin(2 * Math.PI * f0 * h * (i / sr));
    }
    parts.push(note);
  }
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

test.describe('key detection', () => {
  for (const [tonic, minor, name] of [[0, false, 'C'], [9, true, 'Am'], [6, true, 'F#m'], [3, false, 'D#']] as const) {
    test(`finds ${name} in a synthetic piece in that key`, () => {
      const est = detectKey(synthMusic(tonic, minor), 44100);
      expect(est).not.toBeNull();
      expect(keyName(est!.key)).toBe(name);
      expect(est!.score).toBeGreaterThan(0.7);
    });
  }

  test('silence has no key', () => {
    expect(detectKey(new Float32Array(44100 * 3), 44100)).toBeNull();
  });
});

test.describe('units', () => {
  test('transposeKey and labels', () => {
    expect(keyName(transposeKey({ pitchClass: 9, mode: 'minor' }, 2))).toBe('Bm');
    expect(keyName(transposeKey({ pitchClass: 0, mode: 'major' }, -1))).toBe('B');
    // The fraction is dropped towards zero, so +-0.5 never renames the key and +-1.5 counts as +-1.
    expect(keyName(transposeKey({ pitchClass: 0, mode: 'major' }, 0.5))).toBe('C');
    expect(keyName(transposeKey({ pitchClass: 0, mode: 'major' }, -0.5))).toBe('C');
    expect(keyName(transposeKey({ pitchClass: 0, mode: 'major' }, 1.5))).toBe('C#');
    expect(keyName(transposeKey({ pitchClass: 0, mode: 'major' }, -1.5))).toBe('B');
    expect(formatSemitones(2)).toBe('+2');
    expect(formatSemitones(-1.5)).toBe('-1.5');
    expect(formatSemitones(0)).toBe('0');
    expect(snap(1.26, 0.5)).toBe(1.5);
  });
});

test.describe('edit list and history', () => {
  const full = [{ start: 0, end: 1000 }];

  test('trim keeps only the selection; cut removes it; both map to source frames', () => {
    expect(sliceSegments(full, 200, 600)).toEqual([{ start: 200, end: 600 }]);
    expect(cutSegments(full, 200, 600)).toEqual([{ start: 0, end: 200 }, { start: 600, end: 1000 }]);
    const afterCut = cutSegments(full, 200, 600);
    expect(segmentsLength(afterCut)).toBe(600);
    // working frame 250 is source frame 650 after the cut
    expect(sliceSegments(afterCut, 250, 300)).toEqual([{ start: 650, end: 700 }]);
    // a second cut across the join
    expect(cutSegments(afterCut, 150, 300)).toEqual([{ start: 0, end: 150 }, { start: 700, end: 1000 }]);
  });

  test('mergeSegments joins contiguous ranges and drops empty ones', () => {
    expect(mergeSegments([{ start: 0, end: 10 }, { start: 10, end: 20 }, { start: 30, end: 30 }, { start: 40, end: 50 }])).toEqual([{ start: 0, end: 20 }, { start: 40, end: 50 }]);
  });

  test('buildWorkingChannels returns the source itself for a full range and joined copies otherwise', () => {
    const source = [Float32Array.from({ length: 10 }, (_, i) => i)];
    expect(buildWorkingChannels(source, [{ start: 0, end: 10 }])).toBe(source);
    const joined = buildWorkingChannels(source, [{ start: 0, end: 2 }, { start: 7, end: 10 }]);
    expect(Array.from(joined[0])).toEqual([0, 1, 7, 8, 9]);
  });

  test('random edits followed by undo-all restore the original timeline exactly', () => {
    const history = new History({ segments: full, params: DEFAULT_PARAMS });
    let seed = 12345;
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    let steps = 0;
    for (let i = 0; i < 40; i += 1) {
      const segs = history.current.segments;
      const total = segmentsLength(segs);
      if (total < 40) break;
      const a = Math.floor(rand() * (total - 10));
      const b = Math.min(total, a + 1 + Math.floor(rand() * 30));
      const next = rand() < 0.7 ? cutSegments(segs, a, b) : sliceSegments(segs, a, total);
      history.push({ ...history.current, segments: mergeSegments(next) });
      steps += 1;
    }
    expect(steps).toBeGreaterThan(5);
    while (history.canUndo) history.undo();
    expect(history.current.segments).toEqual(full);
    while (history.canRedo) history.redo();
    expect(history.canRedo).toBe(false);
    expect(history.canUndo).toBe(true);
  });

  test('a new edit after undo drops the redo branch', () => {
    const history = new History({ segments: full, params: DEFAULT_PARAMS });
    history.push({ ...history.current, segments: [{ start: 0, end: 500 }] });
    history.undo();
    expect(history.canRedo).toBe(true);
    history.push({ ...history.current, segments: [{ start: 0, end: 300 }] });
    expect(history.canRedo).toBe(false);
  });
});
