/**
 * Fits lesson-slide text into a box by its drawn width, not by a character count: SVG text never wraps by itself,
 * and Georgian letters are wider than Latin ones, so a count tuned for English ran long Georgian headings off the
 * slide. Widths come from Noto Sans Georgian (the font the container installs, fonts-noto-core), measured per glyph
 * class with a safety margin; the slide layout itself lives in lessonSlideSvg.ts.
 */

// Advance widths in em, measured from NotoSansGeorgian-Regular/-Bold (average per class), rounded up.
const WIDTHS = {
  regular: { georgian: 0.66, georgianCaps: 0.7, upper: 0.64, lower: 0.54, digit: 0.58, space: 0.26, narrow: 0.3, other: 0.62 },
  bold: { georgian: 0.69, georgianCaps: 0.73, upper: 0.67, lower: 0.57, digit: 0.59, space: 0.26, narrow: 0.33, other: 0.66 },
} as const;
// Kerning, a fallback font or a wide word can run a few percent over the averages.
const SAFETY = 1.06;
const NARROW = new Set(Array.from(".,:;'\"!|()[]{}-/\\ilIjtf`’‘“”"));
// Wide punctuation that the per-class averages would under-count (Noto Sans: en dash 0.5 em, em dash and ellipsis ~1 em).
const WIDE: Record<string, number> = { '–': 0.52, '—': 1.02, '…': 0.92 };

function charEm(ch: string, bold: boolean): number {
  const w = bold ? WIDTHS.bold : WIDTHS.regular;
  const code = ch.codePointAt(0) ?? 0;
  if (code >= 0x10d0 && code <= 0x10ff) return w.georgian; // Mkhedruli
  if ((code >= 0x1c90 && code <= 0x1cbf) || (code >= 0x10a0 && code <= 0x10cf) || (code >= 0x2d00 && code <= 0x2d2f)) return w.georgianCaps;
  if (ch === ' ') return w.space;
  if (ch in WIDE) return WIDE[ch];
  if (NARROW.has(ch)) return w.narrow;
  if (ch >= '0' && ch <= '9') return w.digit;
  if (ch >= 'A' && ch <= 'Z') return w.upper;
  if (ch >= 'a' && ch <= 'z') return w.lower;
  if (code >= 0x1f000) return 1.2; // emoji
  return w.other;
}

/** The drawn width in pixels of one line of text at this font size. */
export function textWidth(text: string, fontPx: number, bold = false): number {
  let em = 0;
  for (const ch of text) em += charEm(ch, bold);
  return em * fontPx * SAFETY;
}

/** Cuts the line so that it, with a closing ellipsis, fits the width. */
function ellipsize(line: string, maxWidth: number, fontPx: number, bold: boolean): string {
  const chars = Array.from(line.trimEnd());
  while (chars.length && textWidth(`${chars.join('').trimEnd()}…`, fontPx, bold) > maxWidth) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** A word wider than the line is split into pieces that fit. */
function splitWord(word: string, maxWidth: number, fontPx: number, bold: boolean): string[] {
  if (textWidth(word, fontPx, bold) <= maxWidth) return [word];
  const pieces: string[] = [];
  let piece = '';
  for (const ch of word) {
    if (piece && textWidth(piece + ch, fontPx, bold) > maxWidth) {
      pieces.push(piece);
      piece = '';
    }
    piece += ch;
  }
  return piece ? [...pieces, piece] : pieces;
}

export interface WrapResult {
  lines: string[];
  /** True when text did not fit in maxLines and the last line was cut with an ellipsis. */
  truncated: boolean;
}

/** Word wrap by drawn width; an unbroken word is split, and text that needs more lines ends with an ellipsis. */
export function wrapToWidth(text: string, maxWidth: number, fontPx: number, maxLines: number, bold = false): WrapResult {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).flatMap((w) => splitWord(w, maxWidth, fontPx, bold));
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && textWidth(`${last} ${word}`, fontPx, bold) <= maxWidth) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= maxLines) return { lines, truncated: false };
  const kept = lines.slice(0, Math.max(1, maxLines));
  kept[kept.length - 1] = ellipsize(`${kept[kept.length - 1]} ${lines[kept.length]}`, maxWidth, fontPx, bold);
  return { lines: kept, truncated: true };
}

/**
 * Picks the first (largest) size at which the text fits whole within its line limit, trying the attempts in order;
 * when none does, the last attempt is used and its text is cut with an ellipsis.
 */
export function fitText(text: string, maxWidth: number, attempts: { size: number; maxLines: number }[], bold = false): { size: number; lines: string[] } {
  for (const { size, maxLines } of attempts) {
    const { lines, truncated } = wrapToWidth(text, maxWidth, size, maxLines, bold);
    if (!truncated) return { size, lines };
  }
  const last = attempts[attempts.length - 1];
  return { size: last.size, lines: wrapToWidth(text, maxWidth, last.size, last.maxLines, bold).lines };
}
