/**
 * Puts times on lyrics the user pasted, using a transcript of the song with word times (from the speech service):
 * the two texts are matched word by word (a global alignment, so a missed or invented word does not throw the rest off),
 * matched words take the transcript's times, and the words in between are spread over the gap. Songs are sung, so the
 * transcript is often wrong in places; what matters is that enough words match to anchor the timing.
 * Also builds lines straight from a transcript when nothing was pasted.
 * Not here: calling the speech service (that is the backend), .lrc files (lrc.ts), tapping by hand (tapSync.ts).
 */
import { MIN_WORD_SEC, TYPICAL_WORD_SEC, buildLine, normalizeToken, splitLines, tidy, type LyricLine, type LyricWord, type Lyrics } from './model';

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** Fewer matched words than this share of the pasted text means the transcript is not of this song: do not pretend. */
export const MIN_MATCH_RATIO = 0.3;
/** Two words closer than this (1 = identical) count as the same word with a mistake in it. */
const SIMILAR = 0.7;
/** Beyond this many table cells the exact alignment is too slow for a phone; the caller falls back to tap-to-sync. */
const MAX_CELLS = 6_000_000;

export type AlignFailure = 'EMPTY' | 'TOO_LARGE' | 'LOW_MATCH';
export type AlignResult = { ok: true; lyrics: Lyrics; matched: number; ratio: number } | { ok: false; reason: AlignFailure };

/** 1 for equal words, otherwise 1 - edit distance / length of the longer word. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > Math.ceil(long.length * (1 - SIMILAR))) return 0;
  let previous = Array.from({ length: short.length + 1 }, (_, i) => i);
  for (let i = 1; i <= long.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= short.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (long[i - 1] === short[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return 1 - previous[short.length] / long.length;
}

/** For every pasted word, the index of the transcript word it matches, or -1. */
export function matchWords(pasted: string[], transcript: string[]): number[] {
  const m = pasted.length;
  const n = transcript.length;
  const score = new Float32Array((m + 1) * (n + 1));
  const move = new Uint8Array((m + 1) * (n + 1)); // 1 = diagonal, 2 = skip a pasted word, 3 = skip a transcript word
  const GAP = -0.35;
  const at = (i: number, j: number) => i * (n + 1) + j;
  for (let i = 1; i <= m; i += 1) { score[at(i, 0)] = i * GAP; move[at(i, 0)] = 2; }
  for (let j = 1; j <= n; j += 1) { score[at(0, j)] = j * GAP; move[at(0, j)] = 3; }
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const sim = similarity(pasted[i - 1], transcript[j - 1]);
      // A near-miss is worth less than a hit and a clear mismatch is worse than skipping both words.
      const pair = sim >= SIMILAR ? sim : -0.8;
      const diagonal = score[at(i - 1, j - 1)] + pair;
      const skipPasted = score[at(i - 1, j)] + GAP;
      const skipTranscript = score[at(i, j - 1)] + GAP;
      if (diagonal >= skipPasted && diagonal >= skipTranscript) { score[at(i, j)] = diagonal; move[at(i, j)] = 1; }
      else if (skipPasted >= skipTranscript) { score[at(i, j)] = skipPasted; move[at(i, j)] = 2; }
      else { score[at(i, j)] = skipTranscript; move[at(i, j)] = 3; }
    }
  }
  const result = new Array<number>(m).fill(-1);
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const step = move[at(i, j)];
    if (step === 1) {
      if (similarity(pasted[i - 1], transcript[j - 1]) >= SIMILAR) result[i - 1] = j - 1;
      i -= 1; j -= 1;
    } else if (step === 2) i -= 1;
    else j -= 1;
  }
  return result;
}

/** Times for pasted words that found no partner: spread between the nearest matched neighbours, by word length. */
function fillGaps(texts: string[], times: Array<{ start: number; end: number } | null>, songEnd: number): LyricWord[] {
  const out: LyricWord[] = [];
  let i = 0;
  while (i < texts.length) {
    if (times[i]) { out.push({ text: texts[i], ...times[i]! }); i += 1; continue; }
    let j = i;
    while (j < texts.length && !times[j]) j += 1;
    const before = i > 0 ? out[i - 1].end : null;
    const after = j < texts.length ? times[j]!.start : null;
    const gapWords = texts.slice(i, j);
    let from: number;
    let to: number;
    if (before !== null && after !== null) { from = before; to = Math.max(after, before + MIN_WORD_SEC * gapWords.length); }
    else if (before !== null) { from = before; to = Math.min(songEnd, before + TYPICAL_WORD_SEC * gapWords.length); }
    else if (after !== null) { to = after; from = Math.max(0, after - TYPICAL_WORD_SEC * gapWords.length); }
    else { from = 0; to = TYPICAL_WORD_SEC * gapWords.length; }
    const weights = gapWords.map((w) => Math.max(1, normalizeToken(w).length));
    const total = weights.reduce((s, w) => s + w, 0);
    let cursor = from;
    gapWords.forEach((text, k) => {
      const start = cursor;
      cursor += ((to - from) * weights[k]) / total;
      out.push({ text, start, end: k === gapWords.length - 1 ? to : cursor });
    });
    i = j;
  }
  return out;
}

/** Pasted text + a transcript with word times -> lyrics with times. */
export function alignPasted(pastedText: string, transcript: TimedWord[], songEnd: number): AlignResult {
  const lineWords = splitLines(pastedText);
  const flat = lineWords.flat();
  if (flat.length === 0 || transcript.length === 0) return { ok: false, reason: 'EMPTY' };
  if (flat.length * transcript.length > MAX_CELLS) return { ok: false, reason: 'TOO_LARGE' };
  const matches = matchWords(flat.map(normalizeToken), transcript.map((w) => normalizeToken(w.text)));
  const matched = matches.filter((m) => m >= 0).length;
  const ratio = matched / flat.length;
  if (ratio < MIN_MATCH_RATIO) return { ok: false, reason: 'LOW_MATCH' };
  const times = matches.map((m) => (m >= 0 ? { start: transcript[m].start, end: transcript[m].end } : null));
  const words = fillGaps(flat, times, songEnd);
  const lines: LyricLine[] = [];
  let at = 0;
  for (const row of lineWords) {
    lines.push(buildLine(words.slice(at, at + row.length)));
    at += row.length;
  }
  return { ok: true, lyrics: tidy({ lines }), matched, ratio };
}

/** A new line starts after a pause this long, or when the line reaches this many words. */
const LINE_PAUSE_SEC = 0.9;
const LINE_MAX_WORDS = 9;

/** Lyrics from a transcript alone (nothing was pasted): lines are cut at pauses. */
export function linesFromTranscript(transcript: TimedWord[]): Lyrics {
  const lines: LyricLine[] = [];
  let current: LyricWord[] = [];
  for (const word of transcript) {
    const last = current[current.length - 1];
    if (last && (word.start - last.end > LINE_PAUSE_SEC || current.length >= LINE_MAX_WORDS)) {
      lines.push(buildLine(current));
      current = [];
    }
    current.push({ text: word.text, start: word.start, end: word.end });
  }
  if (current.length) lines.push(buildLine(current));
  return tidy({ lines });
}
