/**
 * Product agent — print/print-on-demand size specs at 300 DPI for the
 * digital formats (wall-art ISO sizes, t-shirt, mug wraps, tote, stickers,
 * paper sizes for printable PDFs).
 * Exports: DPI, px, ISO_A_SIZES, isoSizeList, POD_SPECS, PodFormat, PAPER, PaperKey, STICKER.
 *
 * Every pixel size is inches × 300, so a spec can be checked by a test.
 * Sizes follow what POD printers (Printful, Printify) and sublimation
 * blank makers publish as their standard templates.
 */
import { printMeasurement } from './measurements';

export const DPI = 300;
export const px = (inches: number) => Math.round(inches * DPI);
const mmToPx = (mm: number) => Math.round((mm / 25.4) * DPI);

// ISO 216 A-series (mm). Our ISO master file is A2 at 300 DPI; A1 prints
// from the same file at ~212 DPI, still sharp at normal viewing distance.
export const ISO_A_SIZES = [
  { id: 'A1', wMm: 594, hMm: 841 },
  { id: 'A2', wMm: 420, hMm: 594 },
  { id: 'A3', wMm: 297, hMm: 420 },
  { id: 'A4', wMm: 210, hMm: 297 },
  { id: 'A5', wMm: 148, hMm: 210 },
].map((s) => ({ ...s, wPx: mmToPx(s.wMm), hPx: mmToPx(s.hMm) }));

export function isoSizeList(lang: 'ka' | 'en'): string {
  return ISO_A_SIZES.map((s) => `${s.id} ${s.wMm / 10}×${s.hMm / 10} ${lang === 'ka' ? 'სმ' : 'cm'}`).join(', ');
}

export type PodFormat = 'TSHIRT' | 'MUG_11OZ' | 'MUG_15OZ' | 'TOTE';

export const POD_SPECS: Record<PodFormat, { widthPx: number; heightPx: number; inches: string; transparent: boolean; noteEn: string; noteKa: string }> = {
  // 15 × 18 in — the standard DTG/DTF front print area (Printful, Printify).
  TSHIRT: { widthPx: px(15), heightPx: px(18), inches: '15 × 18 in', transparent: true, noteEn: 'T-shirt front print (DTG / DTF / screen)', noteKa: 'მაისურის წინა მხარის ბეჭდვა (DTG / DTF)' },
  // 11 oz sublimation mug: wrap template 9 × 3.5 in (the printable band
  // between handle gaps on a standard 11 oz blank).
  MUG_11OZ: { widthPx: px(9), heightPx: px(3.5), inches: '9 × 3.5 in', transparent: false, noteEn: '11 oz mug sublimation wrap', noteKa: '11 oz ჭიქის სუბლიმაციის შაბლონი' },
  // 15 oz sublimation mug: 9.5 × 4 in wrap template.
  MUG_15OZ: { widthPx: px(9.5), heightPx: px(4), inches: '9.5 × 4 in', transparent: false, noteEn: '15 oz mug sublimation wrap', noteKa: '15 oz ჭიქის სუბლიმაციის შაბლონი' },
  // 12 × 12 in — common tote bag print area.
  TOTE: { widthPx: px(12), heightPx: px(12), inches: '12 × 12 in', transparent: true, noteEn: 'Tote bag print', noteKa: 'ტოტ-ჩანთის ბეჭდვა' },
};

export const PAPER = {
  LETTER: { id: 'Letter', wIn: 8.5, hIn: 11, widthPx: px(8.5), heightPx: px(11), wPt: 612, hPt: 792 },
  A4: { id: 'A4', wIn: 210 / 25.4, hIn: 297 / 25.4, widthPx: mmToPx(210), heightPx: mmToPx(297), wPt: (210 / 25.4) * 72, hPt: (297 / 25.4) * 72 },
} as const;
export type PaperKey = keyof typeof PAPER;

export function podSize(format: PodFormat, lang: 'ka' | 'en'): string {
  const { widthPx, heightPx } = POD_SPECS[format];
  return printMeasurement(lang, widthPx / DPI, heightPx / DPI);
}

export function paperSize(key: PaperKey, lang: 'ka' | 'en'): string {
  return key === 'LETTER'
    ? printMeasurement(lang, PAPER.LETTER.wIn, PAPER.LETTER.hIn)
    : `21 × 29.7 ${lang === 'ka' ? 'სმ' : 'cm'}`;
}

// Die-cut stickers: each sticker file is 3 × 3 in; on the sheet a white
// offset of 1/8 in surrounds the art, and the cut line sits on its edge.
export const STICKER = { sizePx: px(3), offsetPx: px(0.125), cutLinePx: 4, marginIn: 0.4, gapIn: 0.25, printSizeIn: 2.2 };
