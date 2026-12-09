/**
 * Exam violation evidence (browser side) - the pure rules: how often a picture may be taken, how big it is, which reason code
 * goes with which violation. No DOM, no network: unit-tested with `node --test` (see __tests__/evidenceCore.test.ts).
 * Exports: CLIENT_* limits, createFrameBudget, fitWithin, reasonFor, normalizeConfidence, EvidenceReason, StrikeKind.
 *
 * The server holds the real limits (Backend services/examEvidence/policy.ts: 20 s per type, 40 per attempt). These are a bit
 * stricter on purpose so an honest browser never earns a "too many" answer; they only save useless uploads.
 */

export type StrikeKind = 'tab' | 'copyPaste' | 'fullscreen' | 'faceMissing' | 'multipleFaces' | 'lookingAway' | 'backgroundVoice';

/** Short codes the server accepts (a fixed list - the browser never sends free text about a violation). */
export type EvidenceReason =
  | 'tab_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'paste'
  | 'no_face'
  | 'multiple_faces'
  | 'face_off_center'
  | 'voice_level';

export const CLIENT_COOLDOWN_MS = 30_000; // same violation type
export const CLIENT_MIN_GAP_MS = 5_000; // any two pictures
export const CLIENT_MAX_FRAMES = 40; // per exam attempt
export const FRAME_MAX_EDGE = 640;
export const FRAME_JPEG_QUALITY = 0.6;

export function createFrameBudget() {
  const lastByType = new Map<string, number>();
  let lastAny = -Infinity;
  let taken = 0;
  return {
    /** True (and the budget is used) when a picture of this violation type may be taken now. */
    tryTake(type: string, nowMs: number): boolean {
      if (taken >= CLIENT_MAX_FRAMES) return false;
      if (nowMs - lastAny < CLIENT_MIN_GAP_MS) return false;
      const last = lastByType.get(type);
      if (last !== undefined && nowMs - last < CLIENT_COOLDOWN_MS) return false;
      lastByType.set(type, nowMs);
      lastAny = nowMs;
      taken += 1;
      return true;
    },
    count: () => taken,
  };
}

/** Size of the picture to send: the longest edge capped, the ratio kept, never enlarged. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= 0) return { width: 0, height: 0 };
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export function reasonFor(kind: StrikeKind, pageHidden: boolean): EvidenceReason {
  switch (kind) {
    case 'tab':
      return pageHidden ? 'tab_hidden' : 'window_blur';
    case 'fullscreen':
      return 'fullscreen_exit';
    case 'copyPaste':
      return 'paste';
    case 'faceMissing':
      return 'no_face';
    case 'multipleFaces':
      return 'multiple_faces';
    case 'lookingAway':
      return 'face_off_center';
    case 'backgroundVoice':
      return 'voice_level';
  }
}

/** The face model's score as the server wants it (0..1, two decimals); anything that is not a number is dropped. */
export function normalizeConfidence(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}
