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

/** Parses the text of an .lrc file. Lines without any time tag and without text are ignored. */
export function parseLrc(source: string): Lyrics {
  const raw: RawLine[] = [];
  for (const row of source.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    const stamps = [...row.matchAll(LINE_TAG)];
    if (stamps.length === 0) continue;
    const body = row.replace(LINE_TAG, '').trim();
    if (!body) continue;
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
  const lines: LyricLine[] = raw.map((row, index) => {
    const next = raw[index + 1]?.start ?? row.start + LAST_LINE_SEC;
    const end = Math.max(next, row.start + 0.2);
    if (row.timed && row.timed.length > 0) {
      const words = row.timed.map((w, i) => ({ text: w.text, start: w.start, end: row.timed![i + 1]?.start ?? end }));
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
  for (const line of lyrics.lines) {
    const text = options.wordLevel
      ? line.words.map((w) => `${formatStamp(w.start, '<', '>')}${w.text}`).join(' ')
      : line.words.map((w) => w.text).join(' ');
    rows.push(`${formatStamp(line.start, '[', ']')}${text}`);
  }
  return `${rows.join('\n')}\n`;
}
