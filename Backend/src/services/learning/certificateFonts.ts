/**
 * Fonts and glyph-level text runs for the A4 certificate, which prints in any of the platform's 9 languages
 * (ka en de es fr uk tr hy az). Exports: Face, FontStack, Fonts, TextRun, loadFonts, runsOf, widthOfRuns, drawRuns.
 *
 * One font file only covers part of that range (Latin, Latin-Extended for tr/az, Cyrillic for uk, Armenian for hy,
 * Georgian for ka), so every font is a "face" with a glyph test and each character is drawn with the first face of the
 * stack that has it. A character no face has prints as "?" instead of a missing-glyph box, so odd characters pasted into
 * a course title can never break certificate generation.
 * Georgian: Noto Sans Georgian; everything else: Google Sans (both OFL, shipped in Backend's @fontsource packages).
 * The older landscape certificate in certificateService.ts keeps its own Georgian/Latin helpers.
 */
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';

export interface Face { pdf: PDFFont; has: (codePoint: number) => boolean }
/** Faces in priority order: the first one that has a character's glyph draws it. */
export type FontStack = Face[];
export interface Fonts { bold: FontStack; regular: FontStack; italic: PDFFont }
export interface TextRun { text: string; face: Face }

const sansFile = (subset: string, weight: 400 | 700) => require.resolve(`@fontsource/google-sans/files/google-sans-${subset}-${weight}-normal.woff`);
const georgianFile = (weight: 400 | 700) => require.resolve(`@fontsource/noto-sans-georgian/files/noto-sans-georgian-georgian-${weight}-normal.woff`);

async function stackFor(doc: PDFDocument, weight: 400 | 700): Promise<FontStack> {
  // Latin first so spaces, digits and punctuation inside a Georgian/Cyrillic/Armenian line stay in one consistent face.
  const files = [sansFile('latin', weight), sansFile('latin-ext', weight), sansFile('cyrillic', weight), sansFile('cyrillic-ext', weight), sansFile('armenian', weight), georgianFile(weight)];
  const faces: FontStack = [];
  for (const file of files) {
    const bytes = fs.readFileSync(file);
    const parsed = fontkit.create(bytes);
    faces.push({ pdf: await doc.embedFont(bytes, { subset: true }), has: (cp) => parsed.hasGlyphForCodePoint(cp) });
  }
  return faces;
}

export async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  return { bold: await stackFor(doc, 700), regular: await stackFor(doc, 400), italic: await doc.embedFont(StandardFonts.HelveticaOblique) };
}

const SPACES = /[\u00a0\u2000-\u200b\u202f]/g;

/** Splits text into runs of consecutive characters drawn with the same face. */
export function runsOf(text: string, stack: FontStack): TextRun[] {
  const runs: TextRun[] = [];
  for (const raw of text.replace(SPACES, ' ')) {
    const cp = raw.codePointAt(0) ?? 0;
    if (cp < 0x20) continue;
    let face = stack.find((f) => f.has(cp));
    let ch = raw;
    if (!face) { face = stack[0]; ch = '?'; }
    const last = runs[runs.length - 1];
    if (last && last.face === face) last.text += ch;
    else runs.push({ text: ch, face });
  }
  return runs;
}

/** Width in points; `spacing` is extra tracking after every character but the last. */
export function widthOfRuns(runs: TextRun[], size: number, spacing = 0): number {
  const base = runs.reduce((sum, r) => sum + r.face.pdf.widthOfTextAtSize(r.text, size), 0);
  return spacing ? base + spacing * Math.max(0, runs.reduce((n, r) => n + Array.from(r.text).length, 0) - 1) : base;
}

/** Draws the runs left to right from x (pdf-lib has no tracking option, so spaced text is drawn per character). */
export function drawRuns(page: PDFPage, runs: TextRun[], opts: { x: number; y: number; size: number; color: ReturnType<typeof rgb>; spacing?: number }): void {
  let x = opts.x;
  const spacing = opts.spacing ?? 0;
  for (const run of runs) {
    if (!spacing) {
      page.drawText(run.text, { x, y: opts.y, size: opts.size, font: run.face.pdf, color: opts.color });
      x += run.face.pdf.widthOfTextAtSize(run.text, opts.size);
      continue;
    }
    for (const ch of Array.from(run.text)) {
      page.drawText(ch, { x, y: opts.y, size: opts.size, font: run.face.pdf, color: opts.color });
      x += run.face.pdf.widthOfTextAtSize(ch, opts.size) + spacing;
    }
  }
}
