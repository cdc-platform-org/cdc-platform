// Loudness over time of a raw 16 kHz / 16-bit mono PCM clip (the speech format of
// /live-avatar/speech): one 0..1 value per `windowMs`, so the voice orb can pulse
// with the voice Aia is really playing - computed once from the audio bytes, no
// analyser node, no extra audio graph.
import { AVATAR_SAMPLE_RATE } from '../liveAvatar/pcmPlayer';

// Typical speech RMS sits around 0.1-0.25 of full scale; this maps it to ~0.8.
const FULL_LEVEL_RMS = 0.22;

export function loudnessEnvelope(pcm: Uint8Array, windowMs = 40): number[] {
  const samplesPerWindow = Math.max(1, Math.round((AVATAR_SAMPLE_RATE * windowMs) / 1000));
  const total = Math.floor(pcm.byteLength / 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, total * 2);
  const out: number[] = [];
  for (let start = 0; start < total; start += samplesPerWindow) {
    const end = Math.min(total, start + samplesPerWindow);
    let sum = 0;
    for (let i = start; i < end; i++) {
      const s = view.getInt16(i * 2, true) / 32768;
      sum += s * s;
    }
    out.push(Math.min(1, Math.sqrt(sum / (end - start)) / FULL_LEVEL_RMS));
  }
  return out;
}
