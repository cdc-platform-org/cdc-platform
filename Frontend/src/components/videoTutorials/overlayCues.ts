// Which caption line and which callout card belong to a moment of the video, and whether captions are on: pure functions (no React, no
// network), so they can be tested on their own. Drawn by PlayerOverlays.tsx; loaded by useVideoOverlays.ts. The data is made on the
// server from the measured voice-over (Backend services/videoTutorials/lessonOverlays.ts), both lists sorted by start.

export interface CaptionCue { start: number; end: number; text: string }
export type CalloutKind = 'term' | 'takeaway' | 'source';
export interface VideoCallout { start: number; end: number; kind: CalloutKind; title: string; text: string; /** Document the text comes from. */ source?: string }
export interface VideoOverlays { captions: CaptionCue[]; callouts: VideoCallout[] }

/** The voice pauses for a moment between two lines: the caption stays up over a pause this short instead of blinking. */
const HOLD_SEC = 0.6;

/** Index of the last item that has started at `time`, or -1 (before the first, empty list, not a number). Binary search. */
function lastStarted(items: readonly { start: number }[], time: number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (items[mid].start <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

export function captionAt(captions: readonly CaptionCue[] | undefined, time: number): CaptionCue | null {
  if (!captions?.length) return null;
  const i = lastStarted(captions, time);
  if (i < 0) return null;
  const next = captions[i + 1];
  const end = next && next.start - captions[i].end <= HOLD_SEC ? next.start : captions[i].end;
  return time < end ? captions[i] : null;
}

/** Index of the card on screen at `time`, or -1. */
export function calloutAt(callouts: readonly VideoCallout[] | undefined, time: number): number {
  if (!callouts?.length) return -1;
  const i = lastStarted(callouts, time);
  return i >= 0 && time < callouts[i].end ? i : -1;
}

const PREF_KEY = 'cdc-player-captions';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Captions are on until the learner turns them off. Private mode / blocked storage simply means "nothing remembered". */
export function readCaptionsOn(store: () => Store = () => window.localStorage): boolean {
  try {
    return store().getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveCaptionsOn(on: boolean, store: () => Store = () => window.localStorage): void {
  try {
    store().setItem(PREF_KEY, on ? 'on' : 'off');
  } catch {
    // Not remembered; the button itself still works.
  }
}
