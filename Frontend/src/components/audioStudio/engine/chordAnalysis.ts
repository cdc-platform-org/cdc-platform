/**
 * Starts chord recognition for a song's stems: mixes the harmonic ones (bass, guitar, keys, strings, wind and the
 * remainder; never drums or voices, which blur the chroma) into one mono, decimated copy and sends it to a Web Worker.
 * Best effort: a failure just means "no chords shown". Not here: the DSP (chords.ts), the worker (workers/chords.worker.ts).
 */
import type { ChordAnalysis } from './chords';
import type { ChordResponse } from './workers/chords.worker';

const TARGET_RATE = 11025;

/** Mono mix of the given stems' channels, decimated to about 11 kHz (all the detector looks at). */
export function downmixForChords(stems: Array<{ channels: Float32Array[]; sampleRate: number }>): { data: Float32Array; rate: number } | null {
  if (stems.length === 0) return null;
  const sampleRate = stems[0].sampleRate;
  const factor = Math.max(1, Math.floor(sampleRate / TARGET_RATE));
  const length = Math.floor(Math.max(...stems.map((s) => s.channels[0].length)) / factor);
  const data = new Float32Array(length);
  for (const stem of stems) {
    const weight = 1 / (factor * stem.channels.length * stems.length);
    for (const channel of stem.channels) {
      const usable = Math.min(length, Math.floor(channel.length / factor));
      for (let i = 0; i < usable; i += 1) {
        let sum = 0;
        const from = i * factor;
        for (let j = 0; j < factor; j += 1) sum += channel[from + j];
        data[i] += sum * weight;
      }
    }
  }
  return { data, rate: sampleRate / factor };
}

export function analyzeChords(stems: Array<{ channels: Float32Array[]; sampleRate: number }>): Promise<ChordAnalysis | null> {
  const mix = downmixForChords(stems);
  if (!mix) return Promise.resolve(null);
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./workers/chords.worker.ts', import.meta.url));
    } catch {
      resolve(null);
      return;
    }
    worker.onmessage = (event: MessageEvent<ChordResponse>) => {
      worker.terminate();
      resolve(event.data.ok ? event.data.analysis : null);
    };
    worker.onerror = () => { worker.terminate(); resolve(null); };
    worker.postMessage({ data: mix.data, sampleRate: mix.rate }, [mix.data.buffer]);
  });
}
