/**
 * Web Worker: chord recognition off the main thread (a 5 minute song takes a second or two of FFT work).
 * Input is a mono mix of the harmonic stems, already decimated (see chordAnalysis.ts). Not here: the DSP (chords.ts).
 */
import { detectChords, type ChordAnalysis } from '../chords';

export interface ChordRequest { data: Float32Array; sampleRate: number }
export type ChordResponse = { ok: true; analysis: ChordAnalysis } | { ok: false };

const scope = self as unknown as { onmessage: ((e: MessageEvent<ChordRequest>) => void) | null; postMessage: (m: ChordResponse) => void };

scope.onmessage = (event) => {
  try {
    scope.postMessage({ ok: true, analysis: detectChords(event.data.data, event.data.sampleRate) });
  } catch {
    scope.postMessage({ ok: false });
  }
};
