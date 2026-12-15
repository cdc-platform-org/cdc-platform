/**
 * Waveform peaks for the display: the largest absolute sample per bucket over ALL channels, as ONE channel (wavesurfer
 * draws a single channel mirrored above and below the centre line, the classic look; two channels would show left on top
 * and right below). Computed from the edited timeline, so a cut or trim redraws instantly.
 * Not here: drawing (components/audioStudio/WaveformView.tsx).
 */

/** About 100 buckets per second is plenty up to a 20x zoom; very long tracks are capped to keep drawing cheap. */
const BUCKETS_PER_SECOND = 100;
const MAX_BUCKETS = 60000;

export function computePeaks(channels: Float32Array[], sampleRate: number): Float32Array[] {
  const frames = channels[0]?.length ?? 0;
  if (frames === 0) return [new Float32Array(0)];
  const buckets = Math.max(1, Math.min(MAX_BUCKETS, Math.ceil((frames / sampleRate) * BUCKETS_PER_SECOND)));
  const size = frames / buckets;
  const out = new Float32Array(buckets);
  for (const data of channels) {
    for (let b = 0; b < buckets; b += 1) {
      const from = Math.floor(b * size);
      const to = Math.min(frames, Math.max(from + 1, Math.floor((b + 1) * size)));
      let max = out[b];
      for (let i = from; i < to; i += 1) {
        const a = data[i] < 0 ? -data[i] : data[i];
        if (a > max) max = a;
      }
      out[b] = max;
    }
  }
  return [out];
}
