/**
 * Reads and writes .lrc lyrics files, the format every karaoke player and lyrics site uses:
 *   [mm:ss.xx] a line of text                       (line times)
 *   [mm:ss.xx] <mm:ss.xx>word <mm:ss.xx>word        ("enhanced" LRC: word times too)
 * A line may carry several time tags (a repeated chorus). Tags such as [ar:Artist] are skipped.
 * Not here: the data model (model.ts), where the timing comes from (align.ts, tapSync.ts).
 */
import { buildLine, distributeByLength, splitWords, tidy, type LyricLine, type Lyrics } from './model';

const LINE_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/gu;
const WORD_TAG = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/gu;
/** Last line of a file that has no line after it: shown for this long when its end is not known. */
const LAST_LINE_SEC = 4;
/**
 * A line is never taken to last longer than this just because the next line starts much later: that gap is an instrumental
 * break, not singing, and spreading the words over it would make the colour wipe crawl. The last word of a line with word
 * times is capped the same way. (An empty time tag, "[01:02.50]", marks where a line really ends; see toLrc.)
 */
const MAX_LINE_SEC = 8;
const MAX_LAST_WORD_SEC = 2.5;
/** toLrc writes an end tag when the next line starts later than this after a line ends, and after the last line. */
const END_TAG_GAP_SEC = 1.5;

function seconds(minutes: string, secs: string, fraction: string | undefined): number {
  const frac = fraction ? Number(`0.${fraction}`) : 0;
  return Number(minutes) * 60 + Number(secs) + frac;
}

function formatStamp(t: number, open: string, close: string): string {
  const total = Math.max(0, Math.round(t * 100));
  const minutes = Math.floor(total / 6000);
  const rest = total - minutes * 6000;
  const secs = Math.floor(rest / 100);
  const centis = rest - secs * 100;
  return `${open}${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}${close}`;
}

interface RawLine {
  start: number;
  /** Words with their own start times (enhanced LRC), or null when the line has only a line time. */
  timed: Array<{ text: string; start: number }> | null;
  text: string;
}

/** Parses the text of an .lrc file. Lines without a time tag are ignored; a time tag without text marks the end of the line before it. */
export function parseLrc(source: string): Lyrics {
  const raw: RawLine[] = [];
  const endTags: number[] = [];
  for (const row of source.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    const stamps = [...row.matchAll(LINE_TAG)];
    if (stamps.length === 0) continue;
    const body = row.replace(LINE_TAG, '').trim();
    if (!body) {
      for (const stamp of stamps) endTags.push(seconds(stamp[1], stamp[2], stamp[3]));
      continue;
    }
    const wordStamps = [...body.matchAll(WORD_TAG)];
    let timed: RawLine['timed'] = null;
    let text = body;
    if (wordStamps.length > 0) {
      timed = [];
      for (let i = 0; i < wordStamps.length; i += 1) {
        const from = (wordStamps[i].index ?? 0) + wordStamps[i][0].length;
        const to = i + 1 < wordStamps.length ? wordStamps[i + 1].index ?? body.length : body.length;
        const part = body.slice(from, to).trim();
        const start = seconds(wordStamps[i][1], wordStamps[i][2], wordStamps[i][3]);
        for (const word of splitWords(part)) timed.push({ text: word, start });
      }
      text = body.replace(WORD_TAG, '').replace(/\s+/gu, ' ').trim();
    }
    for (const stamp of stamps) raw.push({ start: seconds(stamp[1], stamp[2], stamp[3]), timed, text });
  }
  raw.sort((a, b) => a.start - b.start);
  // Whatever comes next, a line or an end tag, is where this line stops.
  const boundaries = [...raw.map((row) => row.start), ...endTags].sort((a, b) => a - b);
  const lines: LyricLine[] = raw.map((row) => {
    const next = boundaries.find((time) => time > row.start) ?? row.start + LAST_LINE_SEC;
    const end = Math.min(Math.max(next, row.start + 0.2), row.start + MAX_LINE_SEC);
    if (row.timed && row.timed.length > 0) {
      const lastWord = row.timed.length - 1;
      const words = row.timed.map((w, i) => ({
        text: w.text,
        start: w.start,
        end: i < lastWord ? row.timed![i + 1].start : Math.min(end, w.start + MAX_LAST_WORD_SEC),
      }));
      return buildLine(words);
    }
    return buildLine(distributeByLength(splitWords(row.text), row.start, end));
  });
  return tidy({ lines });
}

export interface LrcWriteOptions {
  /** Write the word times too (enhanced LRC). Players that do not know them show the line, so this is safe to leave on. */
  wordLevel?: boolean;
  title?: string;
  artist?: string;
}

export function toLrc(lyrics: Lyrics, options: LrcWriteOptions = {}): string {
  const rows: string[] = [];
  if (options.title) rows.push(`[ti:${options.title}]`);
  if (options.artist) rows.push(`[ar:${options.artist}]`);
  lyrics.lines.forEach((line, index) => {
    const text = options.wordLevel
      ? line.words.map((w) => `${formatStamp(w.start, '<', '>')}${w.text}`).join(' ')
      : line.words.map((w) => w.text).join(' ');
    rows.push(`${formatStamp(line.start, '[', ']')}${text}`);
    // An empty tag says where the line stops when a pause follows, so the next player (or this one) does not stretch it.
    const next = lyrics.lines[index + 1];
    if (!next || next.start - line.end > END_TAG_GAP_SEC) rows.push(formatStamp(line.end, '[', ']'));
  });
  return `${rows.join('\n')}\n`;
}
