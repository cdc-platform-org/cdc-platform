/**
 * Text layout for the karaoke screen, with no canvas in it: the caller passes a `measure` function, so the same code lays out
 * the live screen, the exported video and the Node unit tests. A line of lyrics is wrapped into at most a few rows (balanced,
 * so two rows are about as wide as each other) at the largest font size that fits, and `focusLine` decides which line the
 * screen shows large at a given moment. Not here: drawing (render.ts), the clock (useKaraoke.ts).
 */
import { cursorAt, type Lyrics } from '../lyrics/model';

/** Width in pixels of `text` at font size `size`. */
export type Measure = (text: string, size: number) => number;

export interface LineFit {
  size: number;
  /** Word indexes of each row, in order. */
  rows: number[][];
}

const SPACE = ' ';

/** Greedy wrap, then a balanced re-split when it came to exactly two rows. A word wider than the box sits alone in its row. */
export function wrapRows(words: string[], size: number, maxWidth: number, measure: Measure): number[][] {
  if (words.length === 0) return [];
  const rows: number[][] = [[]];
  let rowText = '';
  words.forEach((word, index) => {
    const candidate = rowText ? `${rowText}${SPACE}${word}` : word;
    if (rowText && measure(candidate, size) > maxWidth) {
      rows.push([index]);
      rowText = word;
    } else {
      rows[rows.length - 1].push(index);
      rowText = candidate;
    }
  });
  if (rows.length !== 2) return rows;
  // Two rows: move the break to where the wider row is as narrow as it can be.
  const widthOf = (from: number, to: number) => measure(words.slice(from, to).join(SPACE), size);
  let best = rows[0].length;
  let bestWidth = Infinity;
  for (let split = 1; split < words.length; split += 1) {
    const wider = Math.max(widthOf(0, split), widthOf(split, words.length));
    if (wider < bestWidth) { best = split; bestWidth = wider; }
  }
  if (bestWidth > maxWidth) return rows; // no split fits better than the greedy one
  return [Array.from({ length: best }, (_, i) => i), Array.from({ length: words.length - best }, (_, i) => best + i)];
}

/** The largest size from `maxSize` down to `minSize` at which the line needs at most `maxRows` rows; `minSize` if none does. */
export function fitLine(words: string[], maxWidth: number, maxSize: number, minSize: number, maxRows: number, measure: Measure): LineFit {
  for (let size = maxSize; size > minSize; size -= 2) {
    const rows = wrapRows(words, size, maxWidth, measure);
    if (rows.length <= maxRows) return { size, rows };
  }
  return { size: minSize, rows: wrapRows(words, minSize, maxWidth, measure) };
}

export interface Focus {
  /** The line shown large in the middle, or -1 when there are no lyrics. */
  line: number;
  /** True while that line is being sung; false while it is only the line coming up. */
  active: boolean;
  /** 3, 2, 1 in the last three seconds before an upcoming line starts; 0 otherwise. */
  countdown: number;
}

/** A gap longer than this between two lines is shown as "the next line is coming" with a countdown instead of the old line. */
const GAP_SEC = 3.5;
/** The old line stays on screen this long after it ends before the screen moves on to the next. */
const LINGER_SEC = 0.8;
const COUNTDOWN_SEC = 3;

export function focusLine(lyrics: Lyrics, t: number): Focus {
  const lines = lyrics.lines;
  if (lines.length === 0) return { line: -1, active: false, countdown: 0 };
  const cursor = cursorAt(lyrics, t);
  const countdownFor = (index: number) => {
    const wait = lines[index].start - t;
    return wait > 0 && wait <= COUNTDOWN_SEC ? Math.ceil(wait) : 0;
  };
  if (cursor.line < 0) return { line: 0, active: false, countdown: countdownFor(0) };
  const next = cursor.line + 1;
  const ended = t > lines[cursor.line].end + LINGER_SEC;
  if (next < lines.length && ended && lines[next].start - lines[cursor.line].end > GAP_SEC) {
    return { line: next, active: false, countdown: countdownFor(next) };
  }
  return { line: cursor.line, active: true, countdown: 0 };
}
