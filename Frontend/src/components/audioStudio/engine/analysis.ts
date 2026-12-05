/**
 * Key + tempo analysis of a decoded track, started right after loading and never blocking the UI:
 *   key   -> mono, decimated copy (a few MB) sent to a Web Worker (workers/analysis.worker.ts)
 *   tempo -> bpm.ts (browser-side OfflineAudioContext)
 * Both are best-effort guesses; a failure just means "no value shown". Not here: the DSP itself (keyDetect.ts, bpm.ts).
 */
import { detectBpm } from './bpm';
import type { KeyEstimate } from './keyDetect';
import type { KeyResponse } from './workers/analysis.worker';

export interface TrackAnalysis {
  key: KeyEstimate | null;
  bpm: number | null;
}

/** Mono mix at about a quarter of the sample rate: all the key detector looks at (it ignores everything above 2 kHz). */
function downmixForKey(channels: Float32Array[], sampleRate: number): { data: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(sampleRate / 11025));
  const length = Math.floor((channels[0]?.length ?? 0) / factor);
  const data = new Float32Array(length);
  const weight = 1 / (factor * channels.length);
  for (const channel of channels) {
    for (let i = 0; i < length; i += 1) {
      let sum = 0;
      const from = i * factor;
      for (let j = 0; j < factor; j += 1) sum += channel[from + j];
      data[i] += sum * weight;
    }
  }
  return { data, rate: sampleRate / factor };
}

function keyInWorker(data: Float32Array, rate: number): Promise<KeyEstimate | null> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./workers/analysis.worker.ts', import.meta.url));
    } catch (err) {
      reject(err);
      return;
    }
    worker.onmessage = (event: MessageEvent<KeyResponse>) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data.estimate);
      else reject(new Error('key analysis failed'));
    };
    worker.onerror = (err) => { worker.terminate(); reject(err); };
    worker.postMessage({ data, sampleRate: rate }, [data.buffer]);
  });
}

export async function analyzeTrack(channels: Float32Array[], sampleRate: number): Promise<TrackAnalysis> {
  const { data, rate } = downmixForKey(channels, sampleRate);
  const keyPromise = keyInWorker(data, rate).catch(() => null);
  const bpmPromise = detectBpm(channels, sampleRate).then((t) => t?.bpm ?? null).catch(() => null);
  const [key, bpm] = await Promise.all([keyPromise, bpmPromise]);
  return { key, bpm };
}
