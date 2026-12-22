/**
 * Caption lines spoken together in one Gemini request (captionSpeech.ts): which lines share a request, and when each line starts inside
 * the finished audio. Only the time a caption is SHOWN is worked out here; the audio itself is never cut, so a boundary that is a little
 * off moves a subtitle by a moment and can never clip a word.
 */
import { LESSON_PIECE_LIMIT, readWav } from '../ai/geminiSpeech';

/** Neighbouring captions in groups of at most `limit` characters (joined by spaces), in order: one group = one Gemini request. */
export function groupCaptions(captions: string[], limit = LESSON_PIECE_LIMIT): string[][] {
  const groups: string[][] = [];
  let length = 0;
  for (const caption of captions) {
    const last = groups[groups.length - 1];
    if (last && length + 1 + caption.length <= limit) {
      last.push(caption);
      length += 1 + caption.length;
    } else {
      groups.push([caption]);
      length = caption.length;
    }
  }
  return groups;
}

const FRAME_SECONDS = 0.01;
/** A pause between two captions is at least this long; shorter dips are inside words. */
const MIN_PAUSE_SECONDS = 0.12;
/** A frame is quiet under this share of the loud frames' level (about -26 dB). */
const QUIET_SHARE = 0.05;
/** What a second of distance from the expected time costs a pause, in seconds of its length: a long pause nearby beats a short one on the spot. */
const DISTANCE_COST = 0.15;
/** A pause this close to the expected time always counts: a very short caption ("1.") takes longer to say than its characters suggest. */
const MIN_REACH_SECONDS = 0.8;

interface Pause { middle: number; length: number }

/** Where the speech starts and ends, and the pauses between, in seconds; null when the audio is not 16-bit PCM or holds no sound. */
function findPauses(wav: Buffer): { start: number; end: number; pauses: Pause[] } | null {
  const { rate, channels, bits, data } = readWav(wav);
  if (bits !== 16) return null;
  const frameBytes = Math.max(1, Math.round(rate * FRAME_SECONDS)) * channels * 2;
  const frameSeconds = frameBytes / (rate * channels * 2);
  const levels: number[] = [];
  for (let from = 0; from + frameBytes <= data.length; from += frameBytes) {
    let sum = 0;
    for (let i = from; i < from + frameBytes; i += 2) sum += data.readInt16LE(i) ** 2;
    levels.push(Math.sqrt(sum / (frameBytes / 2)));
  }
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.95)] ?? 0;
  if (loud <= 0) return null;
  const isQuiet = (level: number) => level < loud * QUIET_SHARE;
  const first = levels.findIndex((l) => !isQuiet(l));
  let last = levels.length - 1;
  while (last > first && isQuiet(levels[last])) last--;
  const pauses: Pause[] = [];
  let run = 0;
  for (let i = first; i <= last; i++) {
    if (isQuiet(levels[i])) {
      run++;
      continue;
    }
    if (run * frameSeconds >= MIN_PAUSE_SECONDS) pauses.push({ middle: (i - run / 2) * frameSeconds, length: run * frameSeconds });
    run = 0;
  }
  return { start: first * frameSeconds, end: (last + 1) * frameSeconds, pauses };
}

/**
 * When each caption starts in `wav` (seconds, the first is 0), for audio that speaks `captions` in order. The expected time comes from the
 * number of characters; the best pause near it is taken, and the rest is measured again from there, so an error does not add up. Without a
 * pause nearby the expected time stands.
 */
export function captionStarts(wav: Buffer, captions: string[], seconds: number): number[] {
  const speech = findPauses(wav) ?? { start: 0, end: seconds, pauses: [] };
  const starts = [0];
  let previous = speech.start;
  let charsLeft = captions.reduce((sum, c) => sum + c.length, 0);
  for (let i = 1; i < captions.length; i++) {
    const length = (speech.end - previous) * (captions[i - 1].length / charsLeft);
    const expected = previous + length;
    const score = (p: Pause) => p.length - DISTANCE_COST * Math.abs(p.middle - expected);
    // Half a caption away at most (this one's or the next one's): further out the pause belongs to another boundary.
    const nextLength = (speech.end - previous) * (captions[i].length / charsLeft);
    const reach = Math.max(MIN_REACH_SECONDS, Math.min(length, nextLength) / 2);
    const near = speech.pauses.filter((p) => p.middle > previous && Math.abs(p.middle - expected) <= reach);
    const start = near.length ? near.reduce((best, p) => (score(p) > score(best) ? p : best)).middle : expected;
    starts.push(start);
    previous = start;
    charsLeft -= captions[i - 1].length;
  }
  return starts;
}
