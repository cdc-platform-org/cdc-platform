/**
 * The lyrics model of the karaoke screen: lines of words, each with a start and end time in SECONDS OF THE ORIGINAL SONG
 * (the stem mixer's speed change is applied when the screen reads the clock, see karaokeClock in useKaraoke.ts, so the
 * stored times never change). Everything here is pure (no DOM, no audio) and unit-tested in Node.
 * Not here: reading and writing .lrc files (lrc.ts), matching pasted text to a transcript (align.ts), tap-to-sync (tapSync.ts).
 */

export interface LyricWord {
  text: string;
  start: number;
  end: number;
}

export interface LyricLine {
  words: LyricWord[];
  start: number;
  end: number;
}

export interface Lyrics {
  lines: LyricLine[];
}

export const EMPTY_LYRICS: Lyrics = { lines: [] };
/** No word is shown for less than this; also the shortest span a word can be given when times are made up. */
export const MIN_WORD_SEC = 0.08;
/** A guess for how long one word is sung, used only to extend the first / last word beyond what the transcript knows. */
export const TYPICAL_WORD_SEC = 0.35;

/** Words of one line of pasted text. Whitespace separates words; empty input gives no words. */
export function splitWords(line: string): string[] {
  return line.trim().split(/\s+/u).filter(Boolean);
}

/** Lines of words from pasted text. Blank lines are dropped (a blank line in lyrics only separates verses). */
export function splitLines(text: string): string[][] {
  return text.split(/\r?\n/u).map(splitWords).filter((words) => words.length > 0);
}

/** The form words are compared in: Unicode-normalised, lower case, without punctuation, so "Hello," equals "hello". */
export function normalizeToken(word: string): string {
  return word.normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}]/gu, '');
}

export function buildLine(words: LyricWord[]): LyricLine {
  return { words, start: words[0]?.start ?? 0, end: words[words.length - 1]?.end ?? 0 };
}

/**
 * Spreads `texts` over [start, end), each word getting time in proportion to its length (a longer word is sung longer).
 * Used when only the line's time is known: tap-to-sync by line, an .lrc file without word times.
 */
export function distributeByLength(texts: string[], start: number, end: number): LyricWord[] {
  if (texts.length === 0) return [];
  const span = Math.max(end - start, MIN_WORD_SEC * texts.length);
  const weights = texts.map((text) => Math.max(1, normalizeToken(text).length));
  const total = weights.reduce((sum, w) => sum + w, 0);
  let cursor = start;
  return texts.map((text, index) => {
    const wordStart = cursor;
    cursor += (span * weights[index]) / total;
    return { text, start: wordStart, end: index === texts.length - 1 ? start + span : cursor };
  });
}

/**
 * Makes the times of a whole song consistent: every word at least MIN_WORD_SEC long, never before the end of the word
 * before it, lines in order, nothing negative. Alignment and tap-to-sync can both leave small overlaps; the screen needs
 * a strictly ordered timeline to find "the current word" with a binary search.
 */
export function tidy(lyrics: Lyrics): Lyrics {
  let cursor = 0;
  const lines = lyrics.lines.map((line) => {
    const words = line.words.map((word) => {
      const start = Math.max(cursor, word.start, 0);
      const end = Math.max(start + MIN_WORD_SEC, word.end);
      cursor = end;
      return { text: word.text, start, end };
    });
    return buildLine(words);
  });
  return { lines };
}

export function shift(lyrics: Lyrics, seconds: number): Lyrics {
  const move = (t: number) => Math.max(0, t + seconds);
  return {
    lines: lyrics.lines.map((line) => ({
      start: move(line.start),
      end: move(line.end),
      words: line.words.map((word) => ({ text: word.text, start: move(word.start), end: move(word.end) })),
    })),
  };
}

export function wordCount(lyrics: Lyrics): number {
  return lyrics.lines.reduce((sum, line) => sum + line.words.length, 0);
}

export function lastEnd(lyrics: Lyrics): number {
  return lyrics.lines.length ? lyrics.lines[lyrics.lines.length - 1].end : 0;
}

/** The lyrics as plain text again, one line per row (what the paste box shows and what "copy" gives). */
export function toPlainText(lyrics: Lyrics): string {
  return lyrics.lines.map((line) => line.words.map((w) => w.text).join(' ')).join('\n');
}

export interface Cursor {
  /** Index of the line being sung, or -1 before the first line. A line stays current until the next one starts. */
  line: number;
  /** Index of the word being sung inside that line, or -1 between words / before the first one. */
  word: number;
  /** 0..1 progress through the current word (for the colour wipe); 1 for words already sung, 0 for the rest. */
  wordProgress: number;
}

/** Where the song is at time `t`. Binary search over the line starts, so it is cheap to call every animation frame. */
export function cursorAt(lyrics: Lyrics, t: number): Cursor {
  const lines = lyrics.lines;
  let low = 0;
  let high = lines.length - 1;
  let line = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].start <= t) { line = mid; low = mid + 1; } else high = mid - 1;
  }
  if (line < 0) return { line: -1, word: -1, wordProgress: 0 };
  const words = lines[line].words;
  let word = -1;
  for (let i = 0; i < words.length; i += 1) {
    if (words[i].start <= t) word = i; else break;
  }
  if (word < 0) return { line, word: -1, wordProgress: 0 };
  const w = words[word];
  const progress = t >= w.end ? 1 : (t - w.start) / Math.max(w.end - w.start, MIN_WORD_SEC);
  return { line, word, wordProgress: Math.min(1, Math.max(0, progress)) };
}
