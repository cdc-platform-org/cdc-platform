/**
 * Web Worker: musical key detection off the main thread (the UI stays responsive while a long track is analysed).
 * Input is already mixed down to mono and decimated (see analysis.ts), so the message is small.
 * Not here: tempo (bpm.ts needs an OfflineAudioContext, which workers do not have in every browser).
 */
import { detectKey, type KeyEstimate } from '../keyDetect';

export interface KeyRequest { data: Float32Array; sampleRate: number }
export type KeyResponse = { ok: true; estimate: KeyEstimate | null } | { ok: false };

const scope = self as unknown as { onmessage: ((e: MessageEvent<KeyRequest>) => void) | null; postMessage: (m: KeyResponse) => void };

scope.onmessage = (event) => {
  try {
    scope.postMessage({ ok: true, estimate: detectKey(event.data.data, event.data.sampleRate) });
  } catch {
    scope.postMessage({ ok: false });
  }
};
