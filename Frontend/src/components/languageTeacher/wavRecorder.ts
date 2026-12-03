// ============================================================
// Microphone -> 16 kHz / 16-bit / mono PCM WAV, the one format the backend's
// /live-avatar/stt accepts (Azure short-audio recognition). Browsers record
// compressed audio (webm/opus, mp4) through MediaRecorder; we decode that and
// resample it with an OfflineAudioContext, then write a plain WAV header.
// Pure encoding is in encodeWav16kMono so it stays easy to reason about.
// ============================================================

const TARGET_RATE = 16000;

/** Float samples in [-1, 1] at 16 kHz -> a mono 16-bit PCM WAV blob. */
export function encodeWav16kMono(samples: Float32Array): Blob {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeText(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function decodeTo16kMono(blob: Blob): Promise<Float32Array> {
  const Ctor: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctor();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * TARGET_RATE)), TARGET_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  } finally {
    void ctx.close();
  }
}

export interface WavRecording {
  /** Stops recording (if still running) and resolves with the 16 kHz mono WAV. */
  stop(): Promise<Blob>;
}

/**
 * Starts recording. `onMaxReached` fires when the clip hit `maxSeconds` and
 * stopped by itself (the backend refuses longer clips). Rejects when the
 * microphone is unavailable or the permission is denied.
 */
export async function startWavRecording(maxSeconds: number, onMaxReached?: () => void): Promise<WavRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('recording failed'));
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      decodeTo16kMono(new Blob(chunks, { type: recorder.mimeType }))
        .then((samples) => resolve(encodeWav16kMono(samples.subarray(0, maxSeconds * TARGET_RATE))))
        .catch(reject);
    };
  });

  recorder.start();
  const timer = setTimeout(() => {
    if (recorder.state === 'recording') {
      recorder.stop();
      onMaxReached?.();
    }
  }, maxSeconds * 1000);

  return {
    stop: () => {
      clearTimeout(timer);
      if (recorder.state === 'recording') recorder.stop();
      return finished;
    },
  };
}
