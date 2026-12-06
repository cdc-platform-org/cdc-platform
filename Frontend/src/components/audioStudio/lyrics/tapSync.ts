/**
 * Tap-to-sync: the free way to time lyrics. The song plays, the singer taps a key at the start of each line (or each word),
 * and these functions turn the tap times into lyrics. It always works, also for languages the speech service handles badly.
 * Not here: the keyboard handling (the karaoke panel), .lrc files (lrc.ts).
 */
import { buildLine, distributeByLength, splitLines, tidy, type Lyrics } from './model';

/** A line lasts until the next tap, minus this small gap, but never longer than this (a long instrumental break). */
const LINE_GAP_SEC = 0.05;
const MAX_LINE_SEC = 8;
const LAST_LINE_SEC = 4;

/** One tap per line, in order. Lines without a tap (the singer stopped early) are left out of the result. */
export function applyLineTaps(pastedText: string, taps: number[]): Lyrics {
  const rows = splitLines(pastedText);
  const count = Math.min(rows.length, taps.length);
  const lines = [];
  for (let i = 0; i < count; i += 1) {
    const start = taps[i];
    const next = i + 1 < taps.length ? taps[i + 1] - LINE_GAP_SEC : start + LAST_LINE_SEC;
    const end = Math.min(Math.max(next, start + 0.2), start + MAX_LINE_SEC);
    lines.push(buildLine(distributeByLength(rows[i], start, end)));
  }
  return tidy({ lines });
}

/** One tap per word, in order, across the whole text. A word lasts until the next tap, at most MAX_WORD_SEC. */
const MAX_WORD_SEC = 2.5;
export function applyWordTaps(pastedText: string, taps: number[]): Lyrics {
  const rows = splitLines(pastedText);
  const lines = [];
  let at = 0;
  for (const row of rows) {
    if (at >= taps.length) break;
    const words = [];
    for (const text of row) {
      if (at >= taps.length) break;
      const start = taps[at];
      const next = at + 1 < taps.length ? taps[at + 1] : start + 0.6;
      words.push({ text, start, end: Math.min(Math.max(next, start + 0.08), start + MAX_WORD_SEC) });
      at += 1;
    }
    if (words.length) lines.push(buildLine(words));
  }
  return tidy({ lines });
}
