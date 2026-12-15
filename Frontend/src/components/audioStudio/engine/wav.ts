/**
 * WAV writer: float channels -> 16- or 24-bit PCM RIFF. Streams into one preallocated buffer (no intermediate copies).
 * Not here: MP3 (mp3.ts) and rendering (exporter.ts). 16-bit gets TPDF dither so quiet fades do not turn into
 * quantisation noise; 24-bit does not need it.
 */
import type { WavBits } from './types';

export function encodeWav(channels: Float32Array[], sampleRate: number, bits: WavBits = 16): ArrayBuffer {
  const numChannels = channels.length;
  const frames = numChannels ? channels[0].length : 0;
  const bytesPerSample = bits / 8;
  const dataBytes = frames * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => { for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i)); };

  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bits, true);
  writeText(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  const scale = bits === 16 ? 32767 : 8388607;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      let v = channels[c][i];
      if (bits === 16) v += (Math.random() - Math.random()) / 32768; // TPDF dither, +-1 LSB (one 16-bit step is 1/32768 of full scale)
      const clamped = v > 1 ? 1 : v < -1 ? -1 : v;
      const int = Math.round(clamped * scale);
      if (bits === 16) {
        view.setInt16(offset, int, true);
        offset += 2;
      } else {
        view.setUint8(offset, int & 0xff);
        view.setUint8(offset + 1, (int >> 8) & 0xff);
        view.setUint8(offset + 2, (int >> 16) & 0xff);
        offset += 3;
      }
    }
  }
  return buffer;
}
