/**
 * Chord recognition (own implementation, no library): the harmonic part of a song is folded into a 12-bin chroma vector
 * per half-second-ish frame, each frame is scored against the 24 major / minor triads, and a Viterbi pass picks the
 * most likely chord sequence with a penalty for changing chord too often (so passing notes do not flicker).
 * Pure functions, safe in a Web Worker (workers/chords.worker.ts). Not here: where the audio comes from (the stem mixer
 * mixes the pitched stems without drums and voices), drawing (stems/ChordStrip.tsx).
 * Honest limits: triads only (no 7ths / sus / slash chords), a statistical guess, best on clear harmonic stems.
 */
import { fft } from './fft';
import { detectKey, type KeyEstimate } from './keyDetect';

export type ChordQuality = 'maj' | 'min';

export interface ChordSegment {
  /** Seconds on the original (unshifted, unstretched) timeline. */
  start: number;
  end: number;
  /** Pitch class 0 = C ... 11 = B. */
  root: number;
  quality: ChordQuality;
}

export interface ChordAnalysis {
  segments: ChordSegment[];
  key: KeyEstimate | null;
}

const FRAME = 4096;
const HOP = 2048;
const TARGET_RATE = 11025;
/** Cost (in similarity units) of switching chord between two frames: higher = steadier labels. */
const SWITCH_PENALTY = 0.12;
/** A frame whose total energy is below this fraction of the loudest one counts as "no chord". */
const SILENCE_RATIO = 0.02;
const MIN_SEGMENT_SEC = 0.6;

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
/** Major keys written with flats; a minor key uses the flats of its relative major. */
const FLAT_MAJOR_KEYS = new Set([5, 10, 3, 8, 1, 6]); // F Bb Eb Ab Db Gb

/** Spelling of the pitch classes for a key: flats for F, Bb, Eb, Ab, Db, Gb major and their relative minors, sharps otherwise. */
export function prefersFlats(key: { pitchClass: number; mode: 'major' | 'minor' } | null): boolean {
  if (!key) return false;
  const majorPc = key.mode === 'minor' ? (key.pitchClass + 3) % 12 : key.pitchClass;
  return FLAT_MAJOR_KEYS.has(majorPc);
}

/** "Am", "F", "C#m", "Bb": the chord shifted by `semitones` (the key change of the stems) and spelled for the shifted key. */
export function chordName(root: number, quality: ChordQuality, semitones = 0, flats = false): string {
  const pc = (((root + Math.trunc(semitones)) % 12) + 12) % 12;
  return `${(flats ? FLAT_NAMES : SHARP_NAMES)[pc]}${quality === 'min' ? 'm' : ''}`;
}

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

/** Chroma per frame (12 values, normalised to unit length) plus each frame's energy; also the frame start times. */
function chromaFrames(data: Float32Array, rate: number): { chroma: Float64Array[]; energy: Float64Array } {
  const frames = Math.max(0, Math.floor((data.length - FRAME) / HOP) + 1);
  const chroma: Float64Array[] = [];
  const energy = new Float64Array(frames);
  const hann = new Float64Array(FRAME);
  for (let i = 0; i < FRAME; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
  const lo = Math.ceil((80 * FRAME) / rate);
  const hi = Math.min(FRAME / 2 - 1, Math.floor((2000 * FRAME) / rate));
  const binPc = new Int8Array(FRAME / 2);
  for (let k = lo; k <= hi; k += 1) binPc[k] = ((Math.round(12 * Math.log2((k * rate) / FRAME / 440) + 69) % 12) + 12) % 12;
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  for (let f = 0; f < frames; f += 1) {
    const start = f * HOP;
    for (let i = 0; i < FRAME; i += 1) { re[i] = data[start + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    const frame = new Float64Array(12);
    let total = 0;
    for (let k = lo; k <= hi; k += 1) {
      const mag = Math.sqrt(Math.hypot(re[k], im[k])); // compressed, so one loud partial does not decide the chord
      frame[binPc[k]] += mag;
      total += mag;
    }
    energy[f] = total;
    const norm = Math.hypot(...frame);
    chroma.push(norm > 0 ? frame.map((v) => v / norm) as Float64Array : frame);
  }
  return { chroma, energy };
}

/** The 24 triad templates: index = root * 2 + (minor ? 1 : 0), each unit length. */
const TEMPLATES: Float64Array[] = (() => {
  const out: Float64Array[] = [];
  for (let root = 0; root < 12; root += 1) {
    for (const third of [4, 3]) {
      const t = new Float64Array(12);
      t[root] = 1;
      t[(root + third) % 12] = 0.9;
      t[(root + 7) % 12] = 0.8;
      const norm = Math.hypot(...t);
      out.push(t.map((v) => v / norm) as Float64Array);
    }
  }
  return out;
})();

const NO_CHORD = TEMPLATES.length;

function viterbi(scores: Float64Array[]): Int16Array {
  const frames = scores.length;
  const states = TEMPLATES.length + 1;
  const best = new Float64Array(states);
  const next = new Float64Array(states);
  const back = new Int16Array(frames * states);
  for (let s = 0; s < states; s += 1) best[s] = scores[0][s];
  for (let f = 1; f < frames; f += 1) {
    let top = 0;
    for (let s = 1; s < states; s += 1) if (best[s] > best[top]) top = s;
    for (let s = 0; s < states; s += 1) {
      const stay = best[s];
      const jump = best[top] - SWITCH_PENALTY;
      if (stay >= jump) { next[s] = stay + scores[f][s]; back[f * states + s] = s; } else { next[s] = jump + scores[f][s]; back[f * states + s] = top; }
    }
    best.set(next);
  }
  const path = new Int16Array(frames);
  let state = 0;
  for (let s = 1; s < states; s += 1) if (best[s] > best[state]) state = s;
  for (let f = frames - 1; f >= 0; f -= 1) {
    path[f] = state;
    state = back[f * states + state];
  }
  return path;
}

export function detectChords(mono: Float32Array, sampleRate: number): ChordAnalysis {
  const factor = Math.max(1, Math.floor(sampleRate / TARGET_RATE));
  const data = decimate(mono, factor);
  const rate = sampleRate / factor;
  const key = detectKey(mono, sampleRate);
  const { chroma, energy } = chromaFrames(data, rate);
  if (chroma.length === 0) return { segments: [], key };

  const loudest = energy.reduce((m, e) => Math.max(m, e), 0);
  const silent = Array.from(energy, (e) => loudest <= 0 || e < loudest * SILENCE_RATIO);
  const scores = chroma.map((frame, f) => {
    const row = new Float64Array(TEMPLATES.length + 1);
    for (let t = 0; t < TEMPLATES.length; t += 1) {
      let dot = 0;
      for (let i = 0; i < 12; i += 1) dot += frame[i] * TEMPLATES[t][i];
      row[t] = silent[f] ? -1 : dot;
    }
    row[NO_CHORD] = silent[f] ? 1 : 0.2;
    return row;
  });
  const path = viterbi(scores);

  // Frames -> segments; each frame covers HOP samples around its centre.
  const frameSec = HOP / rate;
  const offset = FRAME / 2 / rate - frameSec / 2;
  const total = data.length / rate;
  const segments: ChordSegment[] = [];
  let from = 0;
  for (let f = 1; f <= path.length; f += 1) {
    if (f < path.length && path[f] === path[from]) continue;
    const state = path[from];
    if (state !== NO_CHORD) {
      segments.push({
        start: from === 0 ? 0 : Math.max(0, offset + from * frameSec),
        end: f === path.length ? total : Math.min(total, offset + f * frameSec),
        root: Math.floor(state / 2),
        quality: state % 2 === 1 ? 'min' : 'maj',
      });
    }
    from = f;
  }
  return { segments: mergeShort(segments), key };
}

/** Segments shorter than MIN_SEGMENT_SEC are absorbed by the longer neighbour, then equal neighbours are joined. */
export function mergeShort(segments: ChordSegment[]): ChordSegment[] {
  let list = segments.map((s) => ({ ...s }));
  for (let pass = 0; pass < 3; pass += 1) {
    const out: ChordSegment[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const seg = list[i];
      if (seg.end - seg.start >= MIN_SEGMENT_SEC || list.length === 1) { out.push(seg); continue; }
      const prev = out[out.length - 1];
      const nextSeg = list[i + 1];
      if (prev && (!nextSeg || prev.end - prev.start >= nextSeg.end - nextSeg.start)) prev.end = seg.end;
      else if (nextSeg) nextSeg.start = seg.start;
      else out.push(seg);
    }
    const joined: ChordSegment[] = [];
    for (const seg of out) {
      const last = joined[joined.length - 1];
      if (last && last.root === seg.root && last.quality === seg.quality) last.end = seg.end;
      else joined.push(seg);
    }
    list = joined;
  }
  return list;
}

/** The chord playing at `seconds` of the original timeline, or null in a gap. */
export function chordAt(segments: ChordSegment[], seconds: number): ChordSegment | null {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (seconds < segments[mid].start) hi = mid - 1;
    else if (seconds >= segments[mid].end) lo = mid + 1;
    else return segments[mid];
  }
  return null;
}
