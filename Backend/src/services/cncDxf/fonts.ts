/**
 * CNC studio: the font library of the "Text & signs" tab (Georgian + Latin), read with opentype.js.
 * Exports: FONT_IDS, FontId, FONT_LIBRARY, glyphFor, fontMetrics.
 * The .ttf files live in Backend/public/fonts/cnc (copied into the runtime image with public/); the same files are
 * served to the browser from Frontend/public/fonts/cnc for the live samples in the font list. Licences:
 * BPG fonts GPL-2 (COPYRIGHT-BPG.txt), Noto Serif Georgian and Pacifico SIL OFL 1.1 (OFL-*.txt) - only the
 * outlines go into a customer's DXF, the font files themselves are never part of the download.
 * A font without a letter (Pacifico has no Georgian, the Asomtavruli face no Latin) borrows it from `fallback`.
 */
import path from 'path';
import opentype from 'opentype.js';

export const FONT_IDS = [
  'serif', 'serif-modern', 'geometric', 'sans-bold', 'condensed', 'calligraphic',
  'script', 'rounded', 'mtavruli', 'asomtavruli', 'typewriter', 'single-line',
] as const;
export type FontId = typeof FONT_IDS[number];

interface FontEntry {
  file: string;
  fallback?: FontId;
  /** Letters are first rewritten (Asomtavruli: the Mkhedruli letter's capital of the old script). */
  transform?: (text: string) => string;
  /** Engraved as a centre line (skeleton.ts) instead of filled outlines. */
  singleLine?: boolean;
}

// Mkhedruli ა..ჰ (U+10D0..U+10F0) and Asomtavruli Ⴀ..Ⴥ (U+10A0..U+10C5) are in the same order for ა..ჵ;
// letters with no old-script capital stay as they are.
const toAsomtavruli = (text: string) => text.replace(/[ა-ჵ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x30));

export const FONT_LIBRARY: Record<FontId, FontEntry> = {
  serif: { file: 'bpg-serif.ttf' },
  'serif-modern': { file: 'bpg-serif-modern.ttf' },
  geometric: { file: 'bpg-excelsior.ttf' },
  'sans-bold': { file: 'bpg-sans.ttf' },
  condensed: { file: 'bpg-nino-cond.ttf' },
  calligraphic: { file: 'bpg-gorda.ttf' },
  script: { file: 'pacifico.ttf', fallback: 'calligraphic' },
  rounded: { file: 'bpg-mrgvlovani.ttf' },
  mtavruli: { file: 'bpg-excelsior-caps.ttf' },
  asomtavruli: { file: 'noto-serif-georgian-bold.ttf', fallback: 'serif', transform: toAsomtavruli },
  typewriter: { file: 'bpg-courier-s.ttf' },
  'single-line': { file: 'bpg-nateli.ttf', singleLine: true },
};

// From dist/services/cncDxf (and src/services/cncDxf under ts-node) up to the Backend root.
const FONT_DIR = path.join(__dirname, '..', '..', '..', 'public', 'fonts', 'cnc');
const cache = new Map<FontId, opentype.Font>();

function load(id: FontId): opentype.Font {
  let font = cache.get(id);
  if (!font) {
    font = opentype.loadSync(path.join(FONT_DIR, FONT_LIBRARY[id].file));
    cache.set(id, font);
  }
  return font;
}

export function prepareText(id: FontId, text: string): string {
  const transform = FONT_LIBRARY[id].transform;
  return transform ? transform(text) : text;
}

/** The glyph for one character: from the chosen font, else its fallback, else the chosen font's .notdef. */
export function glyphFor(id: FontId, char: string): { font: opentype.Font; glyph: opentype.Glyph } {
  const font = load(id);
  if (font.charToGlyphIndex(char) > 0) return { font, glyph: font.charToGlyph(char) };
  const fb = FONT_LIBRARY[id].fallback;
  if (fb) {
    const other = load(fb);
    if (other.charToGlyphIndex(char) > 0) return { font: other, glyph: other.charToGlyph(char) };
  }
  return { font, glyph: font.charToGlyph(char) };
}

/** Ascender / descender of the main font in em units (1 = the font size). */
export function fontMetrics(id: FontId): { ascender: number; descender: number } {
  const font = load(id);
  return { ascender: font.ascender / font.unitsPerEm, descender: font.descender / font.unitsPerEm };
}
