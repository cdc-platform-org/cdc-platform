/**
 * MP3 export. Chrome / Edge cannot encode MP3 natively, so the LAME encoder (WASM, LGPL; the @mediabunny/mp3-encoder
 * extension) is loaded the first time someone exports an MP3 and runs in its own Web Worker. Nothing is uploaded.
 * The audio is fed in one-second pieces so the encoder's back-pressure keeps memory flat.
 * Not here: WAV (wav.ts), rendering (exporter.ts).
 */
import { AudioBufferSource, BufferTarget, Mp3OutputFormat, Output, canEncodeAudio } from 'mediabunny';
import type { Mp3Bitrate } from './types';

let registering: Promise<void> | null = null;

async function ensureEncoder(): Promise<void> {
  if (!registering) {
    registering = (async () => {
      if (await canEncodeAudio('mp3')) return;
      const { registerMp3Encoder } = await import('@mediabunny/mp3-encoder');
      registerMp3Encoder();
    })();
    // A failed load must be retryable (offline blip), so the cache is dropped on error.
    registering.catch(() => { registering = null; });
  }
  return registering;
}

export async function encodeMp3(
  channels: Float32Array[],
  sampleRate: number,
  kbps: Mp3Bitrate,
  onProgress?: (fraction: number) => void,
): Promise<ArrayBuffer> {
  await ensureEncoder();
  const numberOfChannels = Math.min(2, channels.length);
  const target = new BufferTarget();
  const output = new Output({ format: new Mp3OutputFormat(), target });
  const source = new AudioBufferSource({ codec: 'mp3', bitrate: kbps * 1000 });
  output.addAudioTrack(source);
  await output.start();
  try {
    const frames = channels[0].length;
    const piece = sampleRate; // one second
    for (let at = 0; at < frames; at += piece) {
      const length = Math.min(piece, frames - at);
      const buffer = new AudioBuffer({ length, numberOfChannels, sampleRate });
      for (let c = 0; c < numberOfChannels; c += 1) buffer.copyToChannel(channels[c].subarray(at, at + length) as Float32Array<ArrayBuffer>, c);
      await source.add(buffer);
      onProgress?.(Math.min(1, (at + length) / frames));
    }
    source.close();
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  }
  if (!target.buffer) throw new Error('MP3 encoding produced no data.');
  return target.buffer;
}
